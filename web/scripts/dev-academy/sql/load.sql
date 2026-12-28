-- Loads one registered synthetic run's domain records. create.mjs wraps this file in a transaction
-- after defining:
--   setting edra.dev_run   the run UUID (transaction-local)
--   pg_temp.fx(doc jsonb)  {lockToken, scenarioHash, academySlug, scenario, mode?}
-- mode 'refresh' (refresh.mjs) runs after sql/refresh.sql emptied the run's academy in the same transaction: the
-- academy row, its year and the registered accounts stay; everything else is loaded again.
-- Existing constraints and triggers stay active. Historical actor context is transaction-local on
-- this privileged connection only; the exam helpers are called the way the domain RPCs call them.
-- Scenario IDs are mapped to run-scoped UUIDs, so two runs never collide.
-- Authored content fields (edra-dev-v3: academy subject, titles, instructions, parts and questions) are optional;
-- without them the generic rows of edra-dev-v1/v2 are loaded unchanged.

create or replace function pg_temp.rid(p_id text) returns uuid language sql stable as $$
  select md5(current_setting('edra.dev_run') || ':' || p_id)::uuid;
$$;

create or replace function pg_temp.track(p_level text, p_track text) returns uuid language sql stable as $$
  select case when p_track is null then null else pg_temp.rid('track:' || p_level || ':' || p_track) end;
$$;

create or replace function pg_temp.act(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user)::text, true);
  perform set_config('request.jwt.claim.sub', '', true);
end;
$$;

-- Preflight: the caller holds this run's loading lock and every account is provisioned.
do $$
declare
  d jsonb := (select doc from pg_temp.fx);
  r edra_private.dev_runs%rowtype;
  refresh boolean := coalesce(d->>'mode', 'create') = 'refresh';
begin
  select * into r from edra_private.dev_runs where id = current_setting('edra.dev_run')::uuid for update;
  if not found or r.state <> (case when refresh then 'ready' else 'loading' end) or r.lock_token is distinct from (d->>'lockToken')::uuid
    or r.lock_expires_at <= now() then
    raise exception 'dev-academy: run is not locked for loading';
  end if;
  if refresh then
    -- refresh.sql checked the registered hash and emptied the academy; its accounts were loaded before.
    if r.academy_id is null or not exists (select 1 from public.academies a where a.id = r.academy_id) then
      raise exception 'dev-academy: refresh needs the run''s existing academy';
    end if;
  else
    if r.academy_id is not null then raise exception 'dev-academy: run already has an academy'; end if;
    if r.scenario_hash <> d->>'scenarioHash' then raise exception 'dev-academy: scenario hash mismatch'; end if;
  end if;
  if (select count(*) from edra_private.dev_accounts a where a.run_id = r.id and a.state = any ((case when refresh then array['created', 'loaded'] else array['created'] end))) <> jsonb_array_length(d->'scenario'->'students') +
      (select count(*) from jsonb_array_elements(d->'scenario'->'staff') x where not (x->>'placeholder')::boolean)
    or exists (select 1 from edra_private.dev_accounts a where a.run_id = r.id and a.state <> all ((case when refresh then array['created', 'loaded'] else array['created'] end))) then
    raise exception 'dev-academy: generated accounts are not all provisioned';
  end if;
  if not exists (select 1 from public.profiles p where p.id = r.developer_id) then
    raise exception 'dev-academy: developer profile is missing';
  end if;
  -- Registered before any domain row, so the suppression triggers see every synthetic effect.
  if not refresh then
    update edra_private.dev_runs set academy_id = pg_temp.rid(d->'scenario'->'academy'->>'id'), updated_at = now()
    where id = r.id;
  end if;
end;
$$;

create temp table fx_people on commit drop as
select x->>'id' as sid, x->>'key' as key, x->>'accountKey' as account_key, x->>'role' as role, x->>'displayName' as name, x->>'phone' as phone,
  x->>'parentPhone' as parent_phone, a.user_id, a.source_run_id, x ? 'pattern' as is_student
from pg_temp.fx, jsonb_array_elements((fx.doc->'scenario'->'staff') || (fx.doc->'scenario'->'students')) x
join edra_private.dev_accounts a on a.run_id = current_setting('edra.dev_run')::uuid and a.logical_id = x->>'accountKey';

do $$
declare
  s jsonb := (select doc->'scenario' from pg_temp.fx);
  v_run uuid := current_setting('edra.dev_run')::uuid;
  refresh boolean := coalesce((select doc->>'mode' from pg_temp.fx), 'create') = 'refresh';
  -- A refreshed run keeps its academy; a new one uses the scenario's run-scoped ID set by the preflight.
  academy uuid := (select academy_id from edra_private.dev_runs where id = current_setting('edra.dev_run')::uuid);
  revision_type uuid;
  year_start timestamptz := (s->'config'->'academicYear'->>'startsAt')::timestamptz;
  reference_at timestamptz := ((s->'config'->>'referenceDate')::date::timestamp at time zone 'Africa/Cairo');
  year_id uuid;
  owner_id uuid;
  developer uuid;
  e record;
  target public.exams%rowtype;
  content jsonb;
  snapshot jsonb;
  publication uuid;
begin
  select user_id into owner_id from fx_people where key = 'staff:owner';
  select developer_id into developer from edra_private.dev_runs where id = v_run;
  if owner_id is null or (select count(*) from fx_people) <> jsonb_array_length(s->'students') +
      (select count(*) from jsonb_array_elements(s->'staff') x where not (x->>'placeholder')::boolean) then
    raise exception 'dev-academy: scenario people do not match the registered accounts';
  end if;

  -- Academy, its automatically initialized year, staff and the real developer as Instructor.
  if refresh then
    update public.academies set subject = coalesce(s->'academy'->>'subject', subject) where id = academy;
  else
    insert into public.academies (id, name, created_by, slug, icon, subject, created_at, updated_at)
    values (academy, s->'academy'->>'name', owner_id, (select doc->>'academySlug' from pg_temp.fx), 'school',
      coalesce(s->'academy'->>'subject', 'Mathematics'),
      year_start, year_start);
  end if;
  select y.id into year_id from public.academic_years y where y.academy_id = academy and y.closed_at is null;
  if year_id is null or (select y.start_year from public.academic_years y where y.id = year_id)
    <> extract(year from (s->'config'->'academicYear'->>'startsOn')::date) then
    raise exception 'dev-academy: the current academic year does not match the scenario reference date';
  end if;

  -- Student learning is gated per year; the synthetic academy has started it so students can use the app.
  update public.academic_years set student_learning_started_at = year_start, student_learning_started_by = owner_id,
    student_learning_start_source = 'manager' where id = year_id and student_learning_started_at is null;

  insert into public.academy_memberships (academy_id, user_id, role, created_by, created_at)
  select academy, p.user_id, p.role::public.academy_role, owner_id, year_start from fx_people p where not p.is_student
  union all select academy, developer, 'instructor', owner_id, year_start;

  insert into public.academy_levels (academy_id, level_id, sort_order)
  select academy, l.level_id, (row_number() over (order by l.first_pos))::smallint
  from (select g->>'levelKey' as level_id, min(i) as first_pos
        from jsonb_array_elements(s->'groups') with ordinality t(g, i) group by 1) l;

  insert into public.academy_tracks (id, academy_id, level_id, name, sort_order, created_at)
  select pg_temp.track(t.level_id, t.track), academy, t.level_id, initcap(t.track),
    (row_number() over (partition by t.level_id order by t.first_pos))::smallint, year_start
  from (select g->>'levelKey' as level_id, g->>'track' as track, min(i) as first_pos
        from jsonb_array_elements(s->'groups') with ordinality t(g, i) where g->>'track' is not null group by 1, 2) t;

  insert into public.groups (id, academy_id, academic_year_id, level_id, track_id, name, created_at, updated_at)
  select pg_temp.rid(g->>'id'), academy, year_id, g->>'levelKey', pg_temp.track(g->>'levelKey', g->>'track'), g->>'name',
    year_start, year_start
  from jsonb_array_elements(s->'groups') g;

  -- Students: linked accounts, completed onboarding, one current-year in-person record each. A refresh reuses the
  -- record and academy profile IDs the registered account had (refresh.sql), so student URLs stay valid.
  create temp table if not exists fx_kept_records (logical_id text primary key, record_id uuid not null, profile_id uuid not null) on commit drop;
  create temp table fx_students on commit drop as
  select p.sid, p.user_id, p.source_run_id, p.name, p.phone, p.parent_phone,
    coalesce(k.record_id, pg_temp.rid(pl->>'id')) as record_id, coalesce(k.profile_id, pg_temp.rid(p.sid || ':academy-profile')) as profile_id,
    pg_temp.rid(pl->>'groupId') as group_id, pl->>'levelKey' as level_id,
    pg_temp.track(pl->>'levelKey', pl->>'track') as track_id, (pl->>'enrolledAt')::timestamptz as enrolled_at,
    case when pl->>'mode' = 'online-only' then 'online_only' else 'in_person' end::public.student_participation_type as ptype
  from fx_people p join jsonb_array_elements(s->'placements') pl on pl->>'studentId' = p.sid
  left join fx_kept_records k on k.logical_id = p.account_key
  where p.is_student;
  if (select count(*) from fx_students) <> (s->'config'->>'studentCount')::integer then raise exception 'dev-academy: placed student count differs from scenario'; end if;

  -- Account-level profiles survive a refresh (they are not academy rows), so run-owned ones are brought up to date;
  -- shared students keep their owning academy's global profile untouched.
  insert into public.student_profiles (user_id, level_id, parent_phone, parent_phone_verified_at, created_at, updated_at)
  select user_id, level_id, parent_phone, enrolled_at, enrolled_at, enrolled_at from fx_students where source_run_id is null
  on conflict (user_id) do update set level_id = excluded.level_id, parent_phone = excluded.parent_phone,
    parent_phone_verified_at = excluded.parent_phone_verified_at, updated_at = excluded.updated_at;
  insert into public.student_profiles (user_id, level_id, parent_phone, parent_phone_verified_at, created_at, updated_at)
  select user_id, level_id, parent_phone, enrolled_at, enrolled_at, enrolled_at from fx_students where source_run_id is not null
  on conflict (user_id) do nothing;
  insert into public.academy_student_profiles (id, academy_id, created_at, created_by, user_id, linked_at)
  select profile_id, academy, enrolled_at, owner_id, user_id, enrolled_at from fx_students;
  insert into public.annual_student_records (id, academy_id, academic_year_id, academy_student_profile_id, full_name,
    student_phone, parent_phone, level_id, track_id, primary_group_id, participation_type, created_at, updated_at, created_by)
  select record_id, academy, year_id, profile_id, name, phone, parent_phone, level_id, track_id, group_id, ptype,
    enrolled_at, enrolled_at, owner_id
  from fx_students;

  -- Recurring group schedules; upcoming activity is derived from these, never from future sessions.
  -- From edra-dev-v7 a schedule may also be a one-off (make-up or level revision) with dated sessions.
  insert into public.schedules (id, academy_id, academic_year_id, title, kind, audience, group_id, level_id, mandatory, location,
    created_by, created_at, updated_at)
  select pg_temp.rid(sc->>'id'), academy, year_id, coalesce(sc->>'title', g->>'name'),
    coalesce(sc->>'kind', 'recurring')::public.schedule_kind, coalesce(sc->>'audience', 'group')::public.schedule_audience,
    pg_temp.rid(sc->>'groupId'), case when sc->>'audience' = 'level' then sc->>'levelKey' end, coalesce((sc->>'mandatory')::boolean, true),
    'Main hall', owner_id, coalesce((sc->>'createdAt')::timestamptz, year_start), coalesce((sc->>'createdAt')::timestamptz, year_start)
  from jsonb_array_elements(s->'schedules') sc left join jsonb_array_elements(s->'groups') g on g->>'id' = sc->>'groupId';
  insert into public.schedule_sessions (academy_id, academic_year_id, schedule_id, occurs_on, starts_at, ends_at)
  select academy, year_id, pg_temp.rid(sc->>'id'), (o->>'date')::date, (o->>'startTime')::time,
    (o->>'startTime')::time + make_interval(mins => (o->>'durationMinutes')::integer)
  from jsonb_array_elements(s->'schedules') sc, jsonb_array_elements(coalesce(sc->'occurrences', '[]'::jsonb)) o;
  insert into public.schedule_slots (id, academy_id, academic_year_id, schedule_id, weekday, starts_at, ends_at)
  select pg_temp.rid((sc->>'id') || ':slot:' || (sl->>'weekday')), academy, year_id, pg_temp.rid(sc->>'id'),
    (sl->>'weekday')::smallint, (sl->>'startTime')::time,
    (sl->>'startTime')::time + make_interval(mins => (sl->>'durationMinutes')::integer)
  from jsonb_array_elements(s->'schedules') sc, jsonb_array_elements(sc->'slots') sl;

  -- Ended historical sessions with their snapshots, expected rosters and one initial publication.
  create temp table fx_sessions on commit drop as
  select x->>'id' as sid, pg_temp.rid(x->>'id') as id, pg_temp.rid(x->>'groupId') as group_id, pg_temp.rid(x->>'scheduleId') as schedule_id,
    (x->>'startsAt')::timestamptz as starts_at, (x->>'endsAt')::timestamptz as ends_at, p.user_id as starter, p.name as starter_name
  from jsonb_array_elements(s->'sessions') x join fx_people p on p.sid = x->>'startedById';
  if (select count(*) from fx_sessions) <> jsonb_array_length(s->'sessions') then
    raise exception 'dev-academy: a session starter is not a generated staff account';
  end if;

  insert into public.sessions (id, academy_id, academic_year_id, schedule_id, state, started_at, started_by, started_by_name,
    start_key, ended_at, ended_by, ended_by_name, end_reason, auto_end_at, schedule_title, schedule_kind, audience,
    group_id, group_name, level_id, track_id, track_name, mandatory, location)
  select se.id, academy, year_id, sch.id, 'ended', se.starts_at, se.starter, se.starter_name,
    pg_temp.rid(se.sid || ':start-key'), se.ends_at, se.starter, se.starter_name, 'manual',
    greatest(se.ends_at, se.starts_at + interval '90 minutes'), sch.title, sch.kind, sch.audience,
    g.id, g.name, coalesce(g.level_id, sch.level_id), g.track_id, t.name, sch.mandatory, sch.location
  from fx_sessions se
  -- Sessions name their schedule from edra-dev-v7; earlier recipes have one schedule per group.
  join public.schedules sch on sch.academy_id = academy
    and case when se.schedule_id is null then sch.group_id = se.group_id else sch.id = se.schedule_id end
  left join public.groups g on g.id = se.group_id
  left join public.academy_tracks t on t.id = g.track_id;
  if (select count(*) from public.sessions x where x.academy_id = academy) <> jsonb_array_length(s->'sessions') then
    raise exception 'dev-academy: a session did not match its schedule';
  end if;

  -- v8 replacement attendees join another group's session as unexpected, added by the session's starter.
  insert into public.session_roster_entries (academy_id, academic_year_id, session_id, annual_student_record_id, origin,
    level_id, track_id, primary_group_id, participation_type, created_at, added_by, added_by_name)
  select academy, year_id, se.id, st.record_id, coalesce(r->>'origin', 'expected')::public.session_roster_origin,
    st.level_id, st.track_id, st.group_id, 'in_person', se.starts_at,
    case when r->>'origin' = 'unexpected' then se.starter end, case when r->>'origin' = 'unexpected' then se.starter_name end
  from jsonb_array_elements(s->'roster') r
  join fx_sessions se on se.sid = r->>'sessionId'
  join fx_students st on st.sid = r->>'studentId';

  create temp table fx_attendance on commit drop as
  select se.id as session_id, se.ends_at, se.starter, se.starter_name, pg_temp.rid(pb->>'id') as publication_id,
    (pb->>'publishedAt')::timestamptz as published_at, st.record_id, (it->>'status')::public.attendance_status as status
  from jsonb_array_elements(s->'attendancePublications') pb
  join fx_sessions se on se.sid = pb->>'sessionId'
  cross join jsonb_array_elements(pb->'items') it
  join fx_students st on st.sid = it->>'studentId';

  insert into public.attendance_sheets (session_id, academy_id, academic_year_id, revision, published_revision,
    publication_count, last_published_at, last_published_by, last_published_by_name, updated_at)
  select distinct on (session_id) session_id, academy, year_id, 1, 1, 1, published_at, starter, starter_name, published_at
  from fx_attendance order by session_id;
  insert into public.attendance_publications (id, academy_id, academic_year_id, session_id, sequence, kind, revision,
    item_count, published_at, published_by, published_by_name)
  select publication_id, academy, year_id, session_id, 1, 'initial', 1, count(*), published_at, starter, starter_name
  from fx_attendance group by publication_id, session_id, published_at, starter, starter_name;
  insert into public.attendance_records (academy_id, academic_year_id, session_id, annual_student_record_id, status, version,
    source, updated_by, updated_by_name, updated_at, published_status, published_at, published_publication_id)
  select academy, year_id, session_id, record_id, status, 1, 'manual', starter, starter_name, ends_at, status, published_at,
    publication_id
  from fx_attendance;
  insert into public.attendance_publication_items (publication_id, session_id, annual_student_record_id, status)
  select publication_id, session_id, record_id, status from fx_attendance;
  -- The same official effects publication creates; the registry trigger suppresses each one.
  insert into public.attendance_effects (academy_id, academic_year_id, session_id, annual_student_record_id, publication_id,
    effect_type, created_at)
  select academy, year_id, session_id, record_id, publication_id,
    case when status in ('present', 'late') then 'explanation_access' else 'absence_event' end::public.attendance_effect_type,
    published_at
  from fx_attendance where status in ('present', 'late', 'absent');

  -- Assignments: physical Written Work, structure first, then cohort/recipients, work, marks and results.
  create temp table fx_assignments on commit drop as
  select a->>'id' as sid, pg_temp.rid(a->>'id') as id, a->>'kind' as kind, (a->>'week')::integer as week,
    coalesce(a->>'title', format('Week %s homework', a->>'week')) as title, coalesce(a->>'instructions', '') as instructions,
    pg_temp.rid(a->>'groupId') as group_id, coalesce(a->>'audience', 'groups') as audience, a->>'levelKey' as level_key, (a->>'assignedAt')::timestamptz as assigned_at,
    (a->>'dueAt')::timestamptz as due_at, a->'parts' as parts,
    (select p.user_id from fx_people p where p.role = 'instructor' order by p.key
     offset ((i - 1) % 3) limit 1) as author
  from jsonb_array_elements(s->'assignments') with ordinality t(a, i);

  insert into public.assignments (id, academy_id, academic_year_id, title, instructions, audience, level_id, due_at, state, created_by,
    created_at, updated_by, updated_at)
  select id, academy, year_id, title, instructions, audience::public.assignment_audience, level_key, due_at, 'active', author, assigned_at, author, assigned_at
  from fx_assignments;
  insert into public.assignment_audience_groups (assignment_id, academy_id, academic_year_id, group_id)
  select id, academy, year_id, group_id from fx_assignments where audience = 'groups';
  insert into public.assignment_parts (id, academy_id, assignment_id, position, title, instructions, max_score, created_at, kind)
  select pg_temp.rid(p->>'id'), academy, a.id, n::smallint, p->>'title', coalesce(p->>'instructions', ''),
    (p->>'maxScore')::numeric, a.assigned_at, coalesce(p->>'kind', 'file_upload')::public.assignment_part_kind
  from fx_assignments a, jsonb_array_elements(a.parts) with ordinality t(p, n);
  -- A part without authored questions keeps the single unnamed entry worth the whole part.
  insert into public.assignment_part_questions (id, academy_id, assignment_id, part_id, position, prompt, max_score)
  select pg_temp.rid((p->>'id') || ':question:1'), academy, a.id, pg_temp.rid(p->>'id'), 1, '', (p->>'maxScore')::numeric
  from fx_assignments a, jsonb_array_elements(a.parts) p where not p ? 'questions'
  union all
  select pg_temp.rid(q->>'id'), academy, a.id, pg_temp.rid(p->>'id'), (q->>'position')::smallint, q->>'prompt',
    (q->>'maxScore')::numeric
  from fx_assignments a, jsonb_array_elements(a.parts) p, jsonb_array_elements(p->'questions') q where p ? 'questions';
  insert into public.assignment_question_choices (id, academy_id, assignment_id, part_id, question_id, position, label, is_correct)
  select pg_temp.rid((q->>'id') || ':choice:' || n), academy, a.id, pg_temp.rid(p->>'id'), pg_temp.rid(q->>'id'),
    n::smallint, label, chr(64 + n::integer) = q->>'correctChoice'
  from fx_assignments a, jsonb_array_elements(a.parts) p, jsonb_array_elements(p->'questions') q,
    jsonb_array_elements_text(q->'choices') with ordinality t(label, n) where q ? 'choices';
  if exists (select 1 from fx_assignments a join public.assignment_parts p on p.assignment_id = a.id, jsonb_array_elements(a.parts) x
      where p.id = pg_temp.rid(x->>'id') and p.max_score <> (x->>'maxScore')::numeric) then
    raise exception 'dev-academy: an assignment part maximum differs from the scenario';
  end if;

  insert into public.assignment_cohorts (assignment_id, revision, audience_basis, source, captured_at, captured_by)
  select a.id, 1, edra_private.assignment_audience_basis(x), 'first_audience', a.assigned_at, a.author
  from fx_assignments a join public.assignments x on x.id = a.id;

  create temp table fx_assignment_results on commit drop as
  select r->>'id' as sid, a.id as assignment_id, a.kind, a.assigned_at, a.due_at, a.author, st.record_id, r->>'state' as state,
    (r->>'receivedAt')::timestamptz as received_at, (r->>'late')::boolean as late,
    (r->>'gradedAt')::timestamptz as graded_at, (r->>'announcedAt')::timestamptz as announced_at,
    g.user_id as grader, r->'components' as components, coalesce(r->'answers', '[]'::jsonb) as answers
  from jsonb_array_elements(s->'assignmentResults') r
  join fx_assignments a on a.sid = r->>'assignmentId'
  join fx_students st on st.sid = r->>'studentId'
  left join fx_people g on g.sid = r->>'gradedById';
  if (select count(*) from fx_assignment_results) <> jsonb_array_length(s->'assignmentResults')
    or exists (select 1 from fx_assignment_results where components is not null and jsonb_typeof(components) = 'array' and grader is null) then
    raise exception 'dev-academy: assignment results do not resolve';
  end if;

  insert into public.assignment_cohort_members (assignment_id, cohort_revision, annual_student_record_id)
  select assignment_id, 1, record_id from fx_assignment_results;
  insert into public.assignment_recipients (assignment_id, annual_student_record_id, academy_id, academic_year_id, created_at,
    work_status, received_at, work_recorded_by, work_recorded_at, version, updated_at)
  select assignment_id, record_id, academy, year_id, assigned_at,
    case when received_at is null then 'expected' when late then 'late' else 'submitted' end::public.assignment_work_status,
    received_at, case when received_at is not null then coalesce(grader, author) end, received_at,
    case when received_at is null then 1 else 2 end, coalesce(received_at, assigned_at)
  from fx_assignment_results;
  update public.assignments x set cohort_revision = 1,
    recipient_count = (select count(*) from fx_assignment_results r where r.assignment_id = x.id)
  where x.id in (select id from fx_assignments);

  insert into public.assignment_marks (assignment_id, annual_student_record_id, part_id, academy_id, kind, score, updated_by,
    updated_at, from_answers)
  select r.assignment_id, r.record_id, pg_temp.rid(c->>'partId'), academy, 'mark', (c->>'score')::numeric, r.grader, r.graded_at, coalesce((c->>'fromAnswers')::boolean, false)
  from fx_assignment_results r, jsonb_array_elements(r.components) c
  where jsonb_typeof(r.components) = 'array';

  insert into public.assignment_question_answers (assignment_id, annual_student_record_id, part_id, question_id,
    academy_id, choice_id, score, updated_by, updated_at)
  select r.assignment_id, r.record_id, pg_temp.rid(a->>'partId'), pg_temp.rid(a->>'questionId'), academy,
    c.id, (a->>'score')::numeric, r.grader, r.graded_at
  from fx_assignment_results r cross join lateral jsonb_array_elements(r.answers) a
  left join public.assignment_question_choices c on c.question_id = pg_temp.rid(a->>'questionId')
    and c.position = strpos('ABCDEFGHIJ', a->>'choice');

  -- Announced results mirror the publication RPC: ordered part snapshot and the canonical Postgres hash.
  for e in select * from fx_assignment_results where state in ('announced', 'late_announced') order by sid loop
    content := edra_private.assignment_result_content(e.assignment_id, e.record_id);
    select coalesce(jsonb_agg(jsonb_build_object(
        'part_id', p.id, 'position', p.position, 'title', p.title, 'max_score', edra_private.assignment_part_max(p.id)::text,
        'kind', coalesce(m.kind, 'mark'::public.assignment_mark_kind), 'score', coalesce(m.score, 0)::text, 'reason', m.reason,
        'scoring_revision', x.scoring_revision
      ) order by p.position), '[]'::jsonb)
    into snapshot
    from public.assignments x
    join public.assignment_parts p on p.assignment_id = x.id
    left join public.assignment_marks m on m.assignment_id = p.assignment_id and m.part_id = p.id
      and m.annual_student_record_id = e.record_id
    where x.id = e.assignment_id;
    insert into public.assignment_result_publications (id, academy_id, academic_year_id, assignment_id,
      annual_student_record_id, revision, total, max_score, work_status, marks, feedback, content_hash, published_by,
      published_at, scoring_revision)
    select pg_temp.rid(e.sid || ':publication:1'), academy, year_id, e.assignment_id, e.record_id, 1,
      (select coalesce(sum(m.score), 0) from public.assignment_marks m
       where m.assignment_id = e.assignment_id and m.annual_student_record_id = e.record_id),
      edra_private.assignment_max(e.assignment_id), x.work_status, snapshot, x.feedback, md5(content::text), e.grader,
      e.announced_at, a.scoring_revision
    from public.assignment_recipients x join public.assignments a on a.id = x.assignment_id
    where x.assignment_id = e.assignment_id and x.annual_student_record_id = e.record_id
    returning id into publication;
    insert into public.assignment_result_effects (academy_id, assignment_id, annual_student_record_id, publication_id,
      effect_type, created_at)
    values (academy, e.assignment_id, e.record_id, publication, 'result_published', e.announced_at);
    update public.assignment_recipients set published_revision = 1
    where assignment_id = e.assignment_id and annual_student_record_id = e.record_id;
  end loop;

  -- Historical assignments close after all of their work, marking and announcements.
  update public.assignments x set state = 'closed', closed_at = c.closed_at, closed_by = x.created_by,
    updated_at = c.closed_at, updated_by = x.created_by
  from (select a.id, greatest(a.due_at, max(coalesce(r.announced_at, r.graded_at, r.received_at))) + interval '1 hour' as closed_at
        from fx_assignments a join fx_assignment_results r on r.assignment_id = a.id
        where a.kind = 'historical' group by a.id, a.due_at) c
  where x.id = c.id;
  if exists (select 1 from public.assignments x where x.academy_id = academy and x.closed_at >= reference_at) then
    raise exception 'dev-academy: a historical assignment would close after the reference date';
  end if;

  -- Exams: complete authoring while unlocked; paper work through the existing acceptance/announcement helpers.
  create temp table fx_exams on commit drop as
  select x->>'id' as sid, pg_temp.rid(x->>'id') as id, x->>'kind' as kind, x->>'format' as format, (x->>'week')::integer as week,
    (x->>'opensAt')::timestamptz as opens_at, (x->>'scheduledClosesAt')::timestamptz as scheduled_closes_at,
    (x->>'closesAt')::timestamptz as closes_at, (x->>'timerMinutes')::integer as timer, x->'groupIds' as group_ids, coalesce(x->>'audience', 'groups') as audience, x->>'levelKey' as level_key,
    x->'questions' as questions, x->'parts' as parts,
    coalesce(x->>'title', case x->>'kind' when 'historical' then format('Week %s paper exam', x->>'week')
      when 'open' then 'Preparatory practice exam' else 'Secondary practice exam' end) as title,
    coalesce(x->>'instructions', '') as instructions, coalesce(x->>'solutionNotes', '') as solution_notes,
    (select p.user_id from fx_people p where p.role = 'instructor' order by p.key offset ((i - 1) % 3) limit 1) as author,
    greatest(year_start, least((x->>'opensAt')::timestamptz - interval '3 days', reference_at - interval '1 day')) as created_at
  from jsonb_array_elements(s->'exams') with ordinality t(x, i);

  insert into public.exams (id, academy_id, academic_year_id, title, instructions, solution_notes, audience, level_id, time_limit_minutes,
    opens_at, closes_at, actual_closes_at, availability_updated_by, availability_updated_at, created_by, created_at, updated_by,
    updated_at)
  select id, academy, year_id, title, instructions, solution_notes, audience::public.exam_audience, level_key, timer, opens_at, scheduled_closes_at, closes_at,
    author, created_at, author, created_at, author, created_at
  from fx_exams;
  insert into public.exam_audience_groups (exam_id, academy_id, academic_year_id, group_id)
  select x.id, academy, year_id, pg_temp.rid(g) from fx_exams x, jsonb_array_elements_text(x.group_ids) g;
  -- Without authored parts an exam has one part: Written work on paper, Questions online.
  insert into public.exam_parts (id, academy_id, exam_id, position, title, instructions, kind)
  select pg_temp.rid(sid || ':part:1'), academy, id, 1,
    case when format = 'paper' then 'Written work' else 'Questions' end, '',
    case when format = 'paper' then 'written_work' else 'question_sheet' end::public.exam_part_kind
  from fx_exams where parts is null
  union all
  select pg_temp.rid(p->>'id'), academy, x.id, (p->>'position')::smallint, p->>'title', p->>'instructions',
    (p->>'kind')::public.exam_part_kind
  from fx_exams x, jsonb_array_elements(x.parts) p where x.parts is not null;
  insert into public.exam_questions (id, academy_id, exam_id, part_id, position, prompt, model_answer, max_score)
  select pg_temp.rid(q->>'id'), academy, x.id, pg_temp.rid(coalesce(q->>'partId', x.sid || ':part:1')), (q->>'position')::smallint,
    coalesce(q->>'prompt', 'Question ' || (q->>'position')), coalesce(q->>'modelAnswer', ''), (q->>'maxScore')::numeric
  from fx_exams x, jsonb_array_elements(x.questions) q;
  -- Exactly the questions with choices are choice questions (all questions of a v1/v2 'mcq' exam).
  insert into public.exam_choices (id, academy_id, exam_id, question_id, position, label, is_correct)
  select pg_temp.rid((q->>'id') || ':choice:' || n), academy, x.id, pg_temp.rid(q->>'id'), n::smallint, c,
    chr(64 + n::integer) = q->>'correctChoice'
  from fx_exams x, jsonb_array_elements(x.questions) q, jsonb_array_elements_text(q->'choices') with ordinality t(c, n)
  where q ? 'choices';
  if exists (select 1 from fx_exams x where x.kind <> 'historical' and edra_private.exam_issues(x.id) <> '[]'::jsonb) then
    raise exception 'dev-academy: a current exam is not ready';
  end if;

  create temp table fx_exam_results on commit drop as
  select r->>'id' as sid, x.id as exam_id, x.closes_at, st.record_id, r->>'state' as state,
    (r->>'receivedAt')::timestamptz as received_at, (r->>'gradedAt')::timestamptz as graded_at,
    (r->>'announcedAt')::timestamptz as announced_at, g.user_id as grader, r->'components' as components,
    coalesce(r->'answers', '[]'::jsonb) as answers,
    case when r ? 'attempt' then 'online' else 'physical' end as source,
    case when r ? 'attempt' then pg_temp.rid(r->'attempt'->>'id') end as attempt_id,
    (r->'attempt'->>'startedAt')::timestamptz as started_at,
    (r->'attempt'->>'deadlineAt')::timestamptz as deadline_at,
    r->'attempt'->>'reason' as reason
  from jsonb_array_elements(s->'examResults') r
  join fx_exams x on x.sid = r->>'examId'
  join fx_students st on st.sid = r->>'studentId'
  left join fx_people g on g.sid = r->>'gradedById';
  if (select count(*) from fx_exam_results) <> jsonb_array_length(s->'examResults')
    or exists (select 1 from fx_exam_results where received_at is not null and grader is null) then
    raise exception 'dev-academy: exam results do not resolve';
  end if;

  insert into public.exam_work (exam_id, annual_student_record_id, academy_id, academic_year_id, created_at, updated_at)
  select exam_id, record_id, academy, year_id, coalesce(started_at, received_at), received_at from fx_exam_results where received_at is not null;
  insert into public.exam_physical_drafts (exam_id, annual_student_record_id, academy_id, updated_by, updated_at)
  select exam_id, record_id, academy, grader, graded_at from fx_exam_results where received_at is not null and source = 'physical';
  insert into public.exam_attempts (id, academy_id, exam_id, annual_student_record_id, started_at, deadline_at,
    answers_version, last_saved_at)
  select attempt_id, academy, exam_id, record_id, started_at, deadline_at, 1, received_at - interval '1 minute'
  from fx_exam_results where received_at is not null and source = 'online';
  insert into public.exam_online_answers (attempt_id, academy_id, exam_id, question_id, choice_id, text_answer, saved_at)
  select r.attempt_id, academy, r.exam_id, pg_temp.rid(a->>'questionId'), c.id, a->>'textAnswer',
    r.received_at - interval '1 minute'
  from fx_exam_results r cross join lateral jsonb_array_elements(r.answers) a
  left join public.exam_choices c on c.question_id = pg_temp.rid(a->>'questionId')
    and c.position = strpos('ABCDEFGHIJ', a->>'choice')
  where r.source = 'online';

  -- Exam components name the question in partId. Locks are set at the first historical receipt, so the activity helper keeps them instead of using now().
  update public.exams z set work_started_at = f.first_at, structure_locked_at = f.first_at
  from (select exam_id, min(coalesce(started_at, received_at)) as first_at from fx_exam_results where received_at is not null group by exam_id) f
  where z.id = f.exam_id;

  for e in select * from fx_exam_results where received_at is not null order by exam_id, sid loop
    perform pg_temp.act(e.grader);
    select z.* into target from public.exams z where z.id = e.exam_id;
    perform edra_private.accept_exam_submission(target, e.record_id, e.source::public.exam_source,
      coalesce(e.reason, 'physical')::public.exam_finalization_reason, e.received_at,
      case when e.source = 'online' then e.received_at else e.closes_at end);
  end loop;
  insert into public.exam_marks (exam_id, annual_student_record_id, academy_id, question_id, score, updated_by, updated_at)
  select r.exam_id, r.record_id, academy, pg_temp.rid(c->>'partId'), (c->>'score')::numeric, r.grader, r.graded_at
  from fx_exam_results r cross join lateral jsonb_array_elements(r.components) c
  join public.exam_questions q on q.id = pg_temp.rid(c->>'partId')
  join public.exam_parts p on p.id = q.part_id and p.kind = 'written_work'
  where jsonb_typeof(r.components) = 'array';

  insert into public.exam_closures (exam_id, academy_id, closed_at, settled_at)
  select id, academy, closes_at, closes_at from fx_exams where kind = 'historical';

  for e in select * from fx_exam_results where state = 'announced' order by exam_id, sid loop
    perform pg_temp.act(e.grader);
    select z.* into target from public.exams z where z.id = e.exam_id;
    perform edra_private.announce_exam_result(target, e.record_id, false, e.announced_at);
  end loop;
  -- Online solutions qualify at closure even while manual marks are still private/incomplete.
  for e in select * from fx_exam_results where source = 'online' and received_at is not null loop
    select z.* into target from public.exams z where z.id = e.exam_id;
    perform edra_private.refresh_exam_qualification(target, e.record_id, e.closes_at);
  end loop;
  -- Curriculum (edra-dev-v8): sections, taught sessions, replacements, attendance access and learning activity.
  if s->'library' ? 'sections' then
-- @include curriculum.sql
  -- Learning library (edra-dev-v6, v7): placeholder videos, attached assignments, access and synthetic watch progress.
  elsif s ? 'library' then
    insert into public.content_programs (id, academy_id, academic_year_id, level_id, track_id)
    select pg_temp.rid('program:' || l), academy, year_id, l, null
    from (select distinct u->>'levelKey' as l from jsonb_array_elements(s->'library'->'units') u) x;

    for e in select u, (select p.user_id from fx_people p where p.sid = u->>'createdById') as creator
        from jsonb_array_elements(s->'library'->'units') u loop
      perform pg_temp.act(e.creator);
      content := jsonb_build_object('title', e.u->>'title', 'description', e.u->>'description',
        'accessDays', (e.u->>'accessDays')::integer,
        'items', (select jsonb_agg(case when i->>'kind' = 'explanation'
            then jsonb_build_object('id', pg_temp.rid(i->>'id'), 'kind', 'explanation', 'title', i->>'title', 'assetId', pg_temp.rid(i->>'assetId'))
            else jsonb_build_object('id', pg_temp.rid(i->>'id'), 'kind', 'assessment', 'title', i->>'title',
              'assessmentKind', 'assignment', 'assessmentId', pg_temp.rid(i->>'assessmentId')) end order by n)
          from jsonb_array_elements(e.u->'items') with ordinality t(i, n)));
      insert into public.content_lessons (id, academy_id, program_id, created_by, created_at, updated_at, version, state, draft,
        published_revision, published_version)
      values (pg_temp.rid(e.u->>'id'), academy, pg_temp.rid('program:' || (e.u->>'levelKey')), e.creator,
        (e.u->>'createdAt')::timestamptz, coalesce((e.u->>'publishedAt')::timestamptz, (e.u->>'createdAt')::timestamptz),
        case e.u->>'state' when 'published' then 2 when 'published_edited' then 3 else 1 end,
        case e.u->>'state' when 'published_edited' then 'published' else e.u->>'state' end, content,
        case when e.u->>'state' in ('published', 'published_edited') then 1 else 0 end,
        case e.u->>'state' when 'published' then 2 when 'published_edited' then 2 else 0 end);
      insert into public.content_assets (id, academy_id, lesson_id, created_by, kind, name, mime_type, status, duration_seconds,
        placeholder, created_at)
      select pg_temp.rid(a->>'id'), academy, pg_temp.rid(e.u->>'id'), e.creator, 'video', a->>'name', 'video/placeholder', 'ready',
        (a->>'durationSeconds')::numeric, true, (e.u->>'createdAt')::timestamptz
      from jsonb_array_elements(s->'library'->'assets') a where a->>'unitKey' = e.u->>'key';
      if e.u->>'assignmentId' is not null then
        insert into public.content_assessments (academy_id, lesson_id, kind, assessment_id)
        values (academy, pg_temp.rid(e.u->>'id'), 'assignment', pg_temp.rid(e.u->>'assignmentId'));
      end if;
      if e.u->>'state' in ('published', 'published_edited') then
        select draft into snapshot from public.content_lessons where id = pg_temp.rid(e.u->>'id');
        insert into public.content_revisions (lesson_id, academy_id, revision, document, published_by, published_at)
        values (pg_temp.rid(e.u->>'id'), academy, 1, snapshot, e.creator, (e.u->>'publishedAt')::timestamptz);
        if e.u->>'state' = 'published_edited' then
          update public.content_lessons set draft = draft || jsonb_build_object('description', (e.u->>'description') || ' Revised outline.')
          where id = pg_temp.rid(e.u->>'id');
        end if;
      end if;
    end loop;
    perform set_config('request.jwt.claims', '', true);

    create temp table fx_grants on commit drop as
    select pg_temp.rid(g->>'id') as id, g->>'kind' as kind, st.record_id, pg_temp.rid(g->>'unitId') as lesson_id,
      (g->>'startsAt')::timestamptz as starts_at, (g->>'expiresAt')::timestamptz as expires_at, (g->>'revokedAt')::timestamptz as revoked_at,
      g->>'key' as key
    from jsonb_array_elements(s->'library'->'grants') g join fx_students st on st.sid = g->>'studentId';
    insert into public.content_access_accounts (academy_id, academic_year_id, annual_record_id, lesson_id)
    select distinct academy, year_id, record_id, lesson_id from fx_grants;
    insert into public.content_access_grants (id, academy_id, academic_year_id, annual_record_id, lesson_id, kind, actor_id, issued_at,
      starts_at, expires_at, duration_seconds)
    select id, academy, year_id, record_id, lesson_id, kind, owner_id, starts_at, starts_at, expires_at,
      extract(epoch from expires_at - starts_at)::bigint
    from fx_grants where kind = 'staff';
    insert into public.content_access_grants (id, academy_id, academic_year_id, annual_record_id, lesson_id, kind, actor_id, issued_at,
      previous_grant_id, previous_expiry, starts_at, expires_at, duration_seconds)
    select x.id, academy, year_id, x.record_id, x.lesson_id, x.kind, owner_id, x.starts_at - interval '1 day', f.id, f.expires_at,
      x.starts_at, x.expires_at, extract(epoch from x.expires_at - x.starts_at)::bigint
    from fx_grants x join fx_grants f on f.record_id = x.record_id and f.lesson_id = x.lesson_id and f.kind = 'staff'
    where x.kind = 'staff_extension';
    update public.content_access_accounts a set current_grant_id = (select g.id from fx_grants g
      where g.record_id = a.annual_record_id and g.lesson_id = a.lesson_id order by g.starts_at desc limit 1)
    where a.academy_id = academy and exists (select 1 from fx_grants g where g.record_id = a.annual_record_id and g.lesson_id = a.lesson_id);
    insert into public.content_access_revocations (id, grant_id, actor_id, revoked_at, reason)
    select pg_temp.rid('revocation:' || key), id, owner_id, revoked_at, 'Synthetic access revocation' from fx_grants where revoked_at is not null;

    insert into edra_private.content_video_progress (annual_record_id, lesson_id, asset_id, watched, position_seconds, updated_at)
    select st.record_id, pg_temp.rid(p->>'unitId'), pg_temp.rid(p->>'assetId'),
      (select range_agg(numrange((r->>0)::numeric, (r->>1)::numeric, '[)')) from jsonb_array_elements(p->'ranges') r),
      (p->>'positionSeconds')::numeric, (p->>'updatedAt')::timestamptz
    from jsonb_array_elements(s->'library'->'progress') p join fx_students st on st.sid = p->>'studentId';
  end if;

  perform set_config('request.jwt.claims', '', true);

  update edra_private.dev_accounts set annual_student_record_id = null where run_id = v_run and annual_student_record_id is not null;
  update edra_private.dev_accounts a set state = 'loaded', annual_student_record_id = st.record_id, updated_at = now()
  from fx_people p left join fx_students st on st.sid = p.sid
  where a.run_id = v_run and a.user_id = p.user_id;
end;
$$;
