-- Student notifications inbox, announcement detail/class-link recheck, push device lifecycle,
-- and student push delivery outbox.
--
-- Scope: notifications and announcements ONLY. Academic notes are explicitly excluded from the
-- inbox projection, unread totals, mark-all-read writes, and delivery outbox.
begin;

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Student non-announcement notifications (events such as class reminders, deadlines, results, lessons).
--    Announcements remain in public.announcements / public.announcement_recipients and are unioned in the inbox.

create table public.student_notifications (
  id uuid primary key default gen_random_uuid(),
  academy_id uuid not null references public.academies(id) on delete cascade,
  academic_year_id uuid not null references public.academic_years(id) on delete cascade,
  record_id uuid not null references public.annual_student_records(id) on delete cascade,
  kind text not null check (kind in (
    'class_reminder',
    'assignment_due',
    'exam_opening',
    'exam_closing',
    'result_published',
    'lesson_published'
  )),
  category text not null check (category in ('classes', 'assignments', 'exams', 'announcements')),
  source_key text not null check (char_length(btrim(source_key)) between 1 and 200),
  title text not null check (char_length(btrim(title)) between 1 and 150),
  preview text not null default '' check (char_length(preview) <= 240),
  target_kind text check (target_kind in ('session', 'schedule', 'assignment', 'exam', 'content_lesson', 'result')),
  target_id uuid,
  target_starts_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  unique (record_id, kind, source_key),
  constraint student_notifications_target_shape check (
    (target_kind is null and target_id is null and target_starts_at is null)
    or (target_kind = 'result' and target_starts_at is null)
    or (target_kind in ('session', 'schedule', 'assignment', 'exam', 'content_lesson') and target_id is not null)
  ),
  constraint student_notifications_category_matches_kind check (
    (kind = 'class_reminder' and category = 'classes')
    or (kind = 'lesson_published' and category = 'classes')
    or (kind = 'assignment_due' and category = 'assignments')
    or (kind in ('exam_opening', 'exam_closing', 'result_published') and category = 'exams')
  )
);

create index student_notifications_inbox_idx
  on public.student_notifications (record_id, created_at desc, id desc);
create index student_notifications_unread_idx
  on public.student_notifications (record_id)
  where read_at is null;
create index student_notifications_target_idx
  on public.student_notifications (academy_id, target_kind, target_id)
  where target_id is not null;

alter table public.student_notifications enable row level security;
revoke all on table public.student_notifications from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Student native push device tokens (one active row per user + installation, unique per provider + token).
--    Cascades on student_profiles delete so delete_my_account() removes all tokens automatically.

create table public.student_push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.student_profiles(user_id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  provider text not null check (provider in ('apns', 'fcm', 'expo')),
  token text not null check (char_length(token) between 16 and 512 and token !~ '[[:space:][:cntrl:]]'),
  device_id text not null check (char_length(device_id) between 8 and 128 and device_id !~ '[[:space:][:cntrl:]]'),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check (
    provider = 'expo'
    or (platform = 'ios' and provider = 'apns')
    or (platform = 'android' and provider = 'fcm')
  ),
  unique (provider, token),
  unique (user_id, device_id)
);

create index student_push_devices_user_idx on public.student_push_devices (user_id);

alter table public.student_push_devices enable row level security;
revoke all on table public.student_push_devices from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Student push delivery outbox (leased by service_role dispatcher; rechecked against current state on claim).

create table public.student_notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.student_push_devices(id) on delete cascade,
  user_id uuid not null references public.student_profiles(user_id) on delete cascade,
  academy_id uuid not null references public.academies(id) on delete cascade,
  source_kind text not null check (source_kind in ('announcement', 'notification')),
  source_id uuid not null,
  category text not null check (category in ('classes', 'assignments', 'exams', 'announcements')),
  status text not null default 'pending' check (status in ('pending', 'leased', 'sent', 'skipped', 'failed')),
  attempts integer not null default 0,
  leased_until timestamptz,
  next_attempt_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp() + interval '1 hour',
  last_status_code integer,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (device_id, source_kind, source_id)
);

create index student_notification_deliveries_due_idx
  on public.student_notification_deliveries (next_attempt_at)
  where status in ('pending', 'leased');

alter table public.student_notification_deliveries enable row level security;
revoke all on table public.student_notification_deliveries from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Private helpers: preference check, safe preview, permitted linked class, and outbox enqueue triggers.

create function edra_private.student_push_category_enabled(p_user_id uuid, p_category text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case p_category
      when 'classes' then sp.push_classes
      when 'assignments' then sp.push_assignments
      when 'exams' then sp.push_exams
      when 'announcements' then sp.push_announcements
      else false
    end
    from public.student_preferences sp
    where sp.user_id = p_user_id
  ), p_category in ('classes', 'assignments', 'exams', 'announcements'));
$$;

-- Never expose scores/marks in notification previews.
create function edra_private.student_safe_preview(p_kind text, p_preview text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_kind = 'result_published' then 'Your result is ready.'
    else coalesce(p_preview, '')
  end;
$$;

-- Resolves the caller's connected, unarchived, current open-year student records (optionally for one academy).
create function edra_private.my_student_inbox_records(p_academy_id uuid default null)
returns table (
  academy_id uuid,
  academy_name text,
  record_id uuid,
  academic_year_id uuid
)
language sql stable security definer set search_path = '' as $$
  select a.id, a.name, r.id, r.academic_year_id
  from public.academy_student_profiles p
  join public.academies a on a.id = p.academy_id
  join public.annual_student_records r on r.academy_student_profile_id = p.id
  join public.academic_years y on y.id = r.academic_year_id and y.academy_id = p.academy_id and y.closed_at is null
  where auth.uid() is not null
    and edra_auth.session_allowed()
    and not public.is_staff_account()
    and p.user_id = auth.uid()
    and r.archived_at is null
    and (p_academy_id is null or a.id = p_academy_id);
$$;

-- Resolves the permitted linked class (session or schedule occurrence) for a student opening an announcement.
-- Returns null when unattached, online-only, archived, or inaccessible to this student.
create function edra_private.student_announcement_linked_class(
  p_academy_id uuid,
  p_record public.annual_student_records,
  p_announcement public.announcements
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  rec record;
  detail jsonb;
  v_session_id uuid;
  v_schedule_id uuid;
  v_starts_at timestamptz;
begin
  if p_record.id is null or p_record.participation_type <> 'in_person' then
    return null;
  end if;

  select ar.kind, ar.entity_id
  into rec
  from public.announcement_records ar
  where ar.announcement_id = p_announcement.id
    and ar.kind in ('session', 'schedule')
  order by ar.position
  limit 1;

  if found then
    if rec.kind = 'session' then
      v_session_id := rec.entity_id;
    else
      v_schedule_id := rec.entity_id;
    end if;
  elsif p_announcement.class_session_id is not null then
    v_session_id := p_announcement.class_session_id;
  elsif p_announcement.class_schedule_id is not null then
    v_schedule_id := p_announcement.class_schedule_id;
    v_starts_at := p_announcement.class_starts;
  else
    return null;
  end if;

  begin
    detail := public.list_my_student_attendance(p_academy_id, '30_days', v_session_id, v_schedule_id, v_starts_at);
  exception when others then
    return null;
  end;

  if detail is null then
    return null;
  end if;

  return jsonb_build_object(
    'academyId', p_academy_id,
    'sessionId', detail->'sessionId',
    'scheduleId', detail->'scheduleId',
    'title', coalesce(detail->>'title', 'Class'),
    'startsAt', detail->>'startsAt',
    'endsAt', detail->'endsAt',
    'location', detail->'location'
  );
end $$;

create function edra_private.enqueue_student_announcement_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid;
begin
  if new.kind <> 'student' or new.record_id is null then
    return new;
  end if;

  select p.user_id into v_user_id
  from public.annual_student_records r
  join public.academy_student_profiles p on p.id = r.academy_student_profile_id
  where r.id = new.record_id and r.archived_at is null and p.user_id is not null;

  if v_user_id is null then
    return new;
  end if;

  if not edra_private.student_push_category_enabled(v_user_id, 'announcements') then
    return new;
  end if;

  insert into public.student_notification_deliveries (
    device_id, user_id, academy_id, source_kind, source_id, category
  )
  select d.id, v_user_id, new.academy_id, 'announcement', new.announcement_id, 'announcements'
  from public.student_push_devices d
  where d.user_id = v_user_id
  on conflict (device_id, source_kind, source_id) do nothing;

  return new;
end $$;

create trigger announcement_recipients_enqueue_student_push
  after insert on public.announcement_recipients
  for each row
  when (new.kind = 'student')
  execute function edra_private.enqueue_student_announcement_push();

create function edra_private.enqueue_student_notification_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid;
begin
  select p.user_id into v_user_id
  from public.annual_student_records r
  join public.academy_student_profiles p on p.id = r.academy_student_profile_id
  where r.id = new.record_id and r.archived_at is null and p.user_id is not null;

  if v_user_id is null then
    return new;
  end if;

  if not edra_private.student_push_category_enabled(v_user_id, new.category) then
    return new;
  end if;

  insert into public.student_notification_deliveries (
    device_id, user_id, academy_id, source_kind, source_id, category
  )
  select d.id, v_user_id, new.academy_id, 'notification', new.id, new.category
  from public.student_push_devices d
  where d.user_id = v_user_id
  on conflict (device_id, source_kind, source_id) do nothing;

  return new;
end $$;

create trigger student_notifications_enqueue_push
  after insert on public.student_notifications
  for each row
  execute function edra_private.enqueue_student_notification_push();

-- ---------------------------------------------------------------------------------------------------------------
-- 4b. Non-announcement student notification producers:
--     - Event-driven triggers for result_published (assignments & exams) and lesson_published (first publication).
--     - Bounded service-role scheduler (`generate_due_student_notifications`) for Cairo-timed class reminders,
--       assignments due today, exams opening, and multi-day exams closing today.

create function edra_private.student_assignment_result_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.assignment_result_publications;
  v_title text;
  v_year_id uuid;
begin
  if exists (
    select 1 from edra_private.dev_effect_suppressions d
    where d.source_table = 'assignment_result_effects' and d.effect_id = new.id
  ) then
    return null;
  end if;

  select * into strict p from public.assignment_result_publications where id = new.publication_id;
  if p.work_status not in ('submitted', 'late') then
    return null;
  end if;
  if p.revision > 1 and p.previous_total = p.total and p.previous_work_status in ('submitted', 'late') then
    return null;
  end if;

  select r.academic_year_id into v_year_id
  from public.annual_student_records r
  join public.academic_years y on y.id = r.academic_year_id and y.closed_at is null
  join public.academy_student_profiles asp on asp.id = r.academy_student_profile_id and asp.user_id is not null
  where r.id = p.annual_student_record_id and r.archived_at is null;

  if v_year_id is null then
    return null;
  end if;

  select a.title into v_title from public.assignments a where a.id = p.assignment_id;

  insert into public.student_notifications (
    academy_id, academic_year_id, record_id, kind, category, source_key,
    title, preview, target_kind, target_id, target_starts_at
  )
  values (
    p.academy_id, v_year_id, p.annual_student_record_id, 'result_published', 'exams',
    'assignment_result:' || new.id::text,
    left(coalesce(nullif(btrim(v_title), ''), 'Assignment result'), 150),
    'Your result is ready.',
    'result', p.assignment_id, null
  )
  on conflict (record_id, kind, source_key) do nothing;

  return null;
end $$;

create trigger student_notifications_assignment_result
  after insert on public.assignment_result_effects
  for each row
  execute function edra_private.student_assignment_result_notify();

create function edra_private.student_exam_result_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.exam_result_publications;
  v_prev numeric;
  v_title text;
  v_year_id uuid;
begin
  if new.effect_type = 'solutions_qualified' or exists (
    select 1 from edra_private.dev_effect_suppressions d
    where d.source_table = 'exam_result_effects' and d.effect_id = new.id
  ) then
    return null;
  end if;

  select * into strict p from public.exam_result_publications where id = new.publication_id;
  select prev.total into v_prev from public.exam_result_publications prev where prev.id = p.previous_publication_id;
  if v_prev is not null and v_prev = p.total then
    return null;
  end if;

  select r.academic_year_id into v_year_id
  from public.annual_student_records r
  join public.academic_years y on y.id = r.academic_year_id and y.closed_at is null
  join public.academy_student_profiles asp on asp.id = r.academy_student_profile_id and asp.user_id is not null
  where r.id = p.annual_student_record_id and r.archived_at is null;

  if v_year_id is null then
    return null;
  end if;

  select z.title into v_title from public.exams z where z.id = p.exam_id;

  insert into public.student_notifications (
    academy_id, academic_year_id, record_id, kind, category, source_key,
    title, preview, target_kind, target_id, target_starts_at
  )
  values (
    p.academy_id, v_year_id, p.annual_student_record_id, 'result_published', 'exams',
    'exam_result:' || new.id::text,
    left(coalesce(nullif(btrim(v_title), ''), 'Exam result'), 150),
    'Your result is ready.',
    'result', p.exam_id, null
  )
  on conflict (record_id, kind, source_key) do nothing;

  return null;
end $$;

create trigger student_notifications_exam_result
  after insert on public.exam_result_effects
  for each row
  execute function edra_private.student_exam_result_notify();

create function edra_private.student_lesson_published_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_prog public.content_programs;
  v_title text;
begin
  select * into v_prog from public.content_programs where id = new.program_id;
  if not found then
    return null;
  end if;

  select v.document ->> 'title' into v_title
  from public.content_revisions v
  where v.lesson_id = new.id and v.revision = new.published_revision;

  insert into public.student_notifications (
    academy_id, academic_year_id, record_id, kind, category, source_key,
    title, preview, target_kind, target_id, target_starts_at
  )
  select
    new.academy_id,
    v_prog.academic_year_id,
    r.id,
    'lesson_published',
    'classes',
    'lesson:' || new.id::text,
    left(coalesce(nullif(btrim(v_title), ''), 'New lesson'), 150),
    'A new lesson is now available.',
    'content_lesson',
    new.id,
    null
  from public.annual_student_records r
  join public.academic_years y
    on y.id = r.academic_year_id
    and y.academy_id = new.academy_id
    and y.closed_at is null
    and y.student_learning_started_at is not null
  join public.academy_student_profiles asp
    on asp.id = r.academy_student_profile_id
    and asp.user_id is not null
  where r.academy_id = new.academy_id
    and r.academic_year_id = v_prog.academic_year_id
    and r.archived_at is null
    and r.level_id = v_prog.level_id
    and (v_prog.track_id is null or v_prog.track_id = r.track_id)
    and not edra_private.student_access_suspended(r, asp)
    and edra_private.offering_available(r.academy_id, r.level_id, r.track_id)
  on conflict (record_id, kind, source_key) do nothing;

  return null;
end $$;

create trigger student_notifications_lesson_published
  after update of state, published_revision on public.content_lessons
  for each row
  when (old.published_revision = 0 and new.published_revision > 0 and new.state = 'published')
  execute function edra_private.student_lesson_published_notify();

create function public.generate_due_student_notifications(
  p_now timestamptz default clock_timestamp(),
  p_limit integer default 200
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := coalesce(p_now, clock_timestamp());
  v_limit integer := least(greatest(coalesce(p_limit, 200), 1), 500);
  v_today date := (v_now at time zone 'Africa/Cairo')::date;
  v_tomorrow date := ((v_now + interval '65 minutes') at time zone 'Africa/Cairo')::date;
  v_class_sched integer := 0;
  v_class_sess integer := 0;
  v_assign integer := 0;
  v_exam_open integer := 0;
  v_exam_close integer := 0;
begin
  -- 1a. Class reminders for upcoming planned schedule occurrences (respects student_preferences.class_reminder_minutes).
  with candidates as (
    select
      sc.academy_id,
      r.academic_year_id,
      r.id as record_id,
      'schedule:' || sc.id::text || ':' || to_char(occ.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"') as source_key,
      left(coalesce(nullif(btrim(coalesce(n.name, sc.title)), ''), 'Class'), 150) as title,
      case when pref.mins = 60 then 'Starts in 1 hour.' else 'Starts in ' || pref.mins::text || ' minutes.' end as preview,
      sc.id as target_id,
      occ.starts_at as target_starts_at
    from public.schedules sc
    join public.academic_years y
      on y.id = sc.academic_year_id
      and y.academy_id = sc.academy_id
      and y.closed_at is null
      and y.student_learning_started_at is not null
    cross join lateral (
      select g::date as day
      from generate_series(greatest(v_today, y.starts_on), least(v_tomorrow, y.ends_on), interval '1 day') g
    ) d
    join lateral (
      select sl.starts_at
      from public.schedule_slots sl
      where sc.kind = 'recurring' and sl.schedule_id = sc.id and sl.weekday = extract(isodow from d.day)
      union all
      select ss.starts_at
      from public.schedule_sessions ss
      where sc.kind = 'one_off' and ss.schedule_id = sc.id and ss.occurs_on = d.day
    ) o on true
    cross join lateral (
      select ((d.day + o.starts_at) at time zone 'Africa/Cairo') as starts_at
    ) occ
    left join public.schedule_occurrence_names n on n.schedule_id = sc.id and n.occurs_on = d.day
    join public.annual_student_records r
      on r.academy_id = sc.academy_id
      and r.academic_year_id = sc.academic_year_id
      and r.archived_at is null
      and r.participation_type = 'in_person'
      and case sc.audience
        when 'group' then sc.group_id = r.primary_group_id
        when 'level' then sc.level_id = r.level_id
        when 'program' then sc.level_id = r.level_id and sc.track_id = r.track_id
      end
    join public.academy_student_profiles asp
      on asp.id = r.academy_student_profile_id
      and asp.user_id is not null
    left join public.student_preferences sp on sp.user_id = asp.user_id
    cross join lateral (
      select coalesce(sp.class_reminder_minutes, 30) as mins
    ) pref
    where sc.archived_at is null
      and pref.mins > 0
      and occ.starts_at > v_now
      and v_now >= occ.starts_at - make_interval(mins => pref.mins)
      and not edra_private.student_access_suspended(r, asp)
      and edra_private.offering_available(r.academy_id, r.level_id, r.track_id)
      and not exists (
        select 1 from public.sessions s
        where s.schedule_id = sc.id
          and s.archived_at is null
          and (s.started_at at time zone 'Africa/Cairo')::date = d.day
      )
      and not exists (
        select 1 from public.student_notifications existing
        where existing.record_id = r.id
          and existing.kind = 'class_reminder'
          and existing.source_key = 'schedule:' || sc.id::text || ':' || to_char(occ.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"')
      )
    order by occ.starts_at, sc.id, r.id
    limit v_limit
  ), ins as (
    insert into public.student_notifications (
      academy_id, academic_year_id, record_id, kind, category, source_key,
      title, preview, target_kind, target_id, target_starts_at
    )
    select
      c.academy_id, c.academic_year_id, c.record_id, 'class_reminder', 'classes', c.source_key,
      c.title, c.preview, 'schedule', c.target_id, c.target_starts_at
    from candidates c
    on conflict (record_id, kind, source_key) do nothing
    returning 1
  )
  select count(*) into v_class_sched from ins;

  -- 1b. Class reminders for upcoming materialized sessions on the student's roster.
  with candidates as (
    select
      s.academy_id,
      r.academic_year_id,
      r.id as record_id,
      'session:' || s.id::text as source_key,
      left(coalesce(nullif(btrim(coalesce(n.name, s.schedule_title)), ''), 'Class'), 150) as title,
      case when pref.mins = 60 then 'Starts in 1 hour.' else 'Starts in ' || pref.mins::text || ' minutes.' end as preview,
      s.id as target_id,
      s.started_at as target_starts_at
    from public.sessions s
    join public.academic_years y
      on y.id = s.academic_year_id
      and y.academy_id = s.academy_id
      and y.closed_at is null
      and y.student_learning_started_at is not null
    join public.session_roster_entries e on e.session_id = s.id
    join public.annual_student_records r
      on r.id = e.annual_student_record_id
      and r.archived_at is null
      and r.participation_type = 'in_person'
    join public.academy_student_profiles asp
      on asp.id = r.academy_student_profile_id
      and asp.user_id is not null
    left join public.student_preferences sp on sp.user_id = asp.user_id
    left join public.schedule_occurrence_names n
      on n.schedule_id = s.schedule_id
      and n.occurs_on = (s.started_at at time zone 'Africa/Cairo')::date
    cross join lateral (
      select coalesce(sp.class_reminder_minutes, 30) as mins
    ) pref
    where s.archived_at is null
      and pref.mins > 0
      and s.started_at > v_now
      and v_now >= s.started_at - make_interval(mins => pref.mins)
      and not edra_private.student_access_suspended(r, asp)
      and edra_private.offering_available(r.academy_id, r.level_id, r.track_id)
      and not exists (
        select 1 from public.student_notifications existing
        where existing.record_id = r.id
          and existing.kind = 'class_reminder'
          and (
            existing.source_key = 'session:' || s.id::text
            or (
              s.schedule_id is not null
              and existing.target_kind = 'schedule'
              and existing.target_id = s.schedule_id
              and (existing.target_starts_at at time zone 'Africa/Cairo')::date = (s.started_at at time zone 'Africa/Cairo')::date
            )
          )
      )
    order by s.started_at, s.id, r.id
    limit v_limit
  ), ins as (
    insert into public.student_notifications (
      academy_id, academic_year_id, record_id, kind, category, source_key,
      title, preview, target_kind, target_id, target_starts_at
    )
    select
      c.academy_id, c.academic_year_id, c.record_id, 'class_reminder', 'classes', c.source_key,
      c.title, c.preview, 'session', c.target_id, c.target_starts_at
    from candidates c
    on conflict (record_id, kind, source_key) do nothing
    returning 1
  )
  select count(*) into v_class_sess from ins;

  -- 2. Assignments due today in Africa/Cairo (matches Home Today / assignments due-today rule).
  with candidates as (
    select
      x.academy_id,
      r.academic_year_id,
      r.id as record_id,
      'assignment_due:' || x.id::text || ':' || to_char(x.due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"') as source_key,
      left(coalesce(nullif(btrim(x.title), ''), 'Assignment'), 150) as title,
      'Due today.' as preview,
      x.id as target_id,
      x.due_at as target_starts_at
    from public.assignments x
    join public.academic_years y
      on y.id = x.academic_year_id
      and y.academy_id = x.academy_id
      and y.closed_at is null
      and y.student_learning_started_at is not null
    join public.annual_student_records r
      on r.academy_id = x.academy_id
      and r.academic_year_id = x.academic_year_id
      and r.archived_at is null
    join public.academy_student_profiles asp
      on asp.id = r.academy_student_profile_id
      and asp.user_id is not null
    left join public.assignment_recipients ar
      on ar.assignment_id = x.id
      and ar.annual_student_record_id = r.id
    left join public.assignment_online_submissions online
      on online.assignment_id = x.id
      and online.record_id = r.id
    where x.state <> 'archived'
      and x.due_at is not null
      and x.due_at > v_now
      and (x.due_at at time zone 'Africa/Cairo')::date = v_today
      and edra_private.assignment_ready(x.id)
      and (edra_private.assignment_matches_record(x, r) or ar.annual_student_record_id is not null)
      and online.submitted_at is null
      and coalesce(ar.work_status::text, 'not_received') not in ('submitted', 'late', 'excused')
      and not edra_private.student_access_suspended(r, asp)
      and edra_private.offering_available(r.academy_id, r.level_id, r.track_id)
      and not exists (
        select 1
        from public.content_lessons u
        join public.content_programs p on p.id = u.program_id
        where u.id = edra_private.assignment_lesson(x.id)
          and (
            p.academic_year_id <> r.academic_year_id
            or p.level_id <> r.level_id
            or (p.track_id is not null and p.track_id is distinct from r.track_id)
            or coalesce(edra_private.learning_state(r.id, u.id) ->> 'status', '') not in ('active', 'expired')
          )
      )
      and not exists (
        select 1 from public.student_notifications existing
        where existing.record_id = r.id
          and existing.kind = 'assignment_due'
          and existing.source_key = 'assignment_due:' || x.id::text || ':' || to_char(x.due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"')
      )
    order by x.due_at, x.id, r.id
    limit v_limit
  ), ins as (
    insert into public.student_notifications (
      academy_id, academic_year_id, record_id, kind, category, source_key,
      title, preview, target_kind, target_id, target_starts_at
    )
    select
      c.academy_id, c.academic_year_id, c.record_id, 'assignment_due', 'assignments', c.source_key,
      c.title, c.preview, 'assignment', c.target_id, c.target_starts_at
    from candidates c
    on conflict (record_id, kind, source_key) do nothing
    returning 1
  )
  select count(*) into v_assign from ins;

  -- 3. Exams opening now (within a 1-hour lookback so historical exams are never backfilled).
  with candidates as (
    select
      z.academy_id,
      r.academic_year_id,
      r.id as record_id,
      'exam_open:' || z.id::text || ':' || to_char(z.opens_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"') as source_key,
      left(coalesce(nullif(btrim(z.title), ''), 'Exam'), 150) as title,
      'This exam is now open.' as preview,
      z.id as target_id,
      z.opens_at as target_starts_at
    from public.exams z
    join public.academic_years y
      on y.id = z.academic_year_id
      and y.academy_id = z.academy_id
      and y.closed_at is null
      and y.student_learning_started_at is not null
    join public.annual_student_records r
      on r.academy_id = z.academy_id
      and r.academic_year_id = z.academic_year_id
      and r.archived_at is null
    join public.academy_student_profiles asp
      on asp.id = r.academy_student_profile_id
      and asp.user_id is not null
    left join public.exam_work w
      on w.exam_id = z.id
      and w.annual_student_record_id = r.id
    where z.archived_at is null
      and z.opens_at is not null
      and z.opens_at <= v_now
      and z.opens_at > v_now - interval '1 hour'
      and edra_private.exam_phase(z, v_now) = 'open'
      and w.accepted_submission_id is null
      and not edra_private.student_access_suspended(r, asp)
      and edra_private.offering_available(r.academy_id, r.level_id, r.track_id)
      and edra_private.my_exam_discoverable(z, 'open', r.id)
      and not exists (
        select 1 from public.student_notifications existing
        where existing.record_id = r.id
          and existing.kind = 'exam_opening'
          and existing.source_key = 'exam_open:' || z.id::text || ':' || to_char(z.opens_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"')
      )
    order by z.opens_at, z.id, r.id
    limit v_limit
  ), ins as (
    insert into public.student_notifications (
      academy_id, academic_year_id, record_id, kind, category, source_key,
      title, preview, target_kind, target_id, target_starts_at
    )
    select
      c.academy_id, c.academic_year_id, c.record_id, 'exam_opening', 'exams', c.source_key,
      c.title, c.preview, 'exam', c.target_id, c.target_starts_at
    from candidates c
    on conflict (record_id, kind, source_key) do nothing
    returning 1
  )
  select count(*) into v_exam_open from ins;

  -- 4. Multi-day exams closing today in Africa/Cairo (matches Home Today closing-day rule; skips same-day exams already covered by exam_opening).
  with candidates as (
    select
      z.academy_id,
      r.academic_year_id,
      r.id as record_id,
      'exam_close:' || z.id::text || ':' || to_char(win.closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"') as source_key,
      left(coalesce(nullif(btrim(z.title), ''), 'Exam'), 150) as title,
      'Closes today.' as preview,
      z.id as target_id,
      win.closes_at as target_starts_at
    from public.exams z
    cross join lateral (
      select coalesce(least(z.actual_closes_at, z.offering_closed_at), z.closes_at) as closes_at
    ) win
    join public.academic_years y
      on y.id = z.academic_year_id
      and y.academy_id = z.academy_id
      and y.closed_at is null
      and y.student_learning_started_at is not null
    join public.annual_student_records r
      on r.academy_id = z.academy_id
      and r.academic_year_id = z.academic_year_id
      and r.archived_at is null
    join public.academy_student_profiles asp
      on asp.id = r.academy_student_profile_id
      and asp.user_id is not null
    left join public.exam_work w
      on w.exam_id = z.id
      and w.annual_student_record_id = r.id
    where z.archived_at is null
      and z.opens_at is not null
      and win.closes_at is not null
      and win.closes_at > v_now
      and (win.closes_at at time zone 'Africa/Cairo')::date = v_today
      and (z.opens_at at time zone 'Africa/Cairo')::date < v_today
      and edra_private.exam_phase(z, v_now) = 'open'
      and w.accepted_submission_id is null
      and not edra_private.student_access_suspended(r, asp)
      and edra_private.offering_available(r.academy_id, r.level_id, r.track_id)
      and edra_private.my_exam_discoverable(z, 'open', r.id)
      and not exists (
        select 1 from public.student_notifications existing
        where existing.record_id = r.id
          and existing.kind = 'exam_closing'
          and existing.source_key = 'exam_close:' || z.id::text || ':' || to_char(win.closes_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"')
      )
    order by win.closes_at, z.id, r.id
    limit v_limit
  ), ins as (
    insert into public.student_notifications (
      academy_id, academic_year_id, record_id, kind, category, source_key,
      title, preview, target_kind, target_id, target_starts_at
    )
    select
      c.academy_id, c.academic_year_id, c.record_id, 'exam_closing', 'exams', c.source_key,
      c.title, c.preview, 'exam', c.target_id, c.target_starts_at
    from candidates c
    on conflict (record_id, kind, source_key) do nothing
    returning 1
  )
  select count(*) into v_exam_close from ins;

  return jsonb_build_object(
    'classReminders', v_class_sched + v_class_sess,
    'assignmentsDue', v_assign,
    'examsOpening', v_exam_open,
    'examsClosing', v_exam_close,
    'total', v_class_sched + v_class_sess + v_assign + v_exam_open + v_exam_close
  );
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 5. Student-facing RPCs (authenticated callers only; all recheck session, student status, and academy access).

create function public.student_inbox_unread(p_academy_id uuid default null) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare
  v_total integer;
begin
  if auth.uid() is null or not edra_auth.session_allowed() or public.is_staff_account() then
    raise exception 'student_unavailable' using errcode = 'P0001';
  end if;

  with recs as (
    select * from edra_private.my_student_inbox_records(p_academy_id)
  )
  select
    coalesce((
      select count(*)
      from recs
      join public.announcement_recipients x on x.kind = 'student' and x.recipient_key = recs.record_id and x.read_at is null
      join public.announcements a on a.id = x.announcement_id and a.academy_id = recs.academy_id and a.state = 'published'
    ), 0)
    + coalesce((
      select count(*)
      from recs
      join public.student_notifications n on n.record_id = recs.record_id and n.academy_id = recs.academy_id and n.read_at is null
    ), 0)
  into v_total;

  return coalesce(v_total, 0);
end $$;

create function public.list_my_student_inbox(
  p_academy_id uuid default null,
  p_filter text default 'all',
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 30
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_unread integer;
  v_items jsonb;
  v_has_more boolean;
begin
  if auth.uid() is null or not edra_auth.session_allowed() or public.is_staff_account() then
    raise exception 'student_unavailable' using errcode = 'P0001';
  end if;
  if p_filter is null or p_filter not in ('all', 'unread', 'announcements') then
    raise exception 'validation' using errcode = 'P0001';
  end if;
  if (p_before is null) <> (p_before_id is null) then
    raise exception 'validation' using errcode = 'P0001';
  end if;

  if p_academy_id is not null and not exists (
    select 1 from public.academy_student_profiles p where p.user_id = auth.uid() and p.academy_id = p_academy_id
  ) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  v_unread := public.student_inbox_unread(p_academy_id);

  with recs as (
    select * from edra_private.my_student_inbox_records(p_academy_id)
  ),
  feed as (
    select
      a.id,
      'announcement'::text as kind,
      'announcements'::text as category,
      recs.academy_id,
      recs.academy_name,
      a.title,
      left(regexp_replace(a.body, '\s+', ' ', 'g'), 160) as preview,
      edra_private.announcement_person(a.author_id) as author_name,
      a.published_at as created_at,
      a.edited_at,
      (x.read_at is not null) as is_read,
      null::jsonb as target
    from recs
    join public.announcement_recipients x on x.kind = 'student' and x.recipient_key = recs.record_id
    join public.announcements a on a.id = x.announcement_id and a.academy_id = recs.academy_id and a.state = 'published'
    where (p_filter <> 'unread' or x.read_at is null)

    union all

    select
      n.id,
      n.kind,
      n.category,
      recs.academy_id,
      recs.academy_name,
      n.title,
      edra_private.student_safe_preview(n.kind, n.preview) as preview,
      null::text as author_name,
      n.created_at,
      null::timestamptz as edited_at,
      (n.read_at is not null) as is_read,
      case when n.target_kind is not null then
        jsonb_build_object(
          'kind', n.target_kind,
          'id', n.target_id,
          'startsAt', n.target_starts_at
        )
      else null end as target
    from recs
    join public.student_notifications n on n.record_id = recs.record_id and n.academy_id = recs.academy_id
    where p_filter <> 'announcements'
      and (p_filter <> 'unread' or n.read_at is null)
  ),
  paged as (
    select *
    from feed
    where p_before is null or (created_at, id) < (p_before, p_before_id)
    order by created_at desc, id desc
    limit v_limit + 1
  ),
  sliced as (
    select * from paged order by created_at desc, id desc limit v_limit
  )
  select
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'kind', s.kind,
        'category', s.category,
        'academyId', s.academy_id,
        'academyName', s.academy_name,
        'title', s.title,
        'preview', s.preview,
        'authorName', s.author_name,
        'createdAt', s.created_at,
        'editedAt', s.edited_at,
        'read', s.is_read,
        'target', s.target
      ) order by s.created_at desc, s.id desc)
      from sliced s
    ), '[]'::jsonb),
    (select count(*) > v_limit from paged)
  into v_items, v_has_more;

  return jsonb_build_object(
    'unread', v_unread,
    'items', v_items,
    'hasMore', coalesce(v_has_more, false)
  );
end $$;

create function public.mark_my_student_notification_read(p_academy_id uuid, p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  r public.annual_student_records;
begin
  if auth.uid() is null or not edra_auth.session_allowed() or public.is_staff_account() then
    raise exception 'student_unavailable' using errcode = 'P0001';
  end if;
  if p_academy_id is null or p_id is null then
    raise exception 'validation' using errcode = 'P0001';
  end if;
  r := edra_private.my_current_record(p_academy_id);
  if r.id is null or r.archived_at is not null then
    return false;
  end if;
  update public.student_notifications
  set read_at = coalesce(read_at, clock_timestamp())
  where id = p_id and academy_id = p_academy_id and record_id = r.id;
  return found;
end $$;

-- Marks all unread published announcements and student notifications read (never academic notes).
create function public.mark_my_student_inbox_read(p_academy_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_stamp timestamptz := clock_timestamp();
  v_ann integer := 0;
  v_notif integer := 0;
begin
  if auth.uid() is null or not edra_auth.session_allowed() or public.is_staff_account() then
    raise exception 'student_unavailable' using errcode = 'P0001';
  end if;
  if p_academy_id is not null and not exists (
    select 1 from public.academy_student_profiles p where p.user_id = auth.uid() and p.academy_id = p_academy_id
  ) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  with recs as (
    select record_id, academy_id from edra_private.my_student_inbox_records(p_academy_id)
  ),
  upd_ann as (
    update public.announcement_recipients x
    set read_at = v_stamp
    from recs
    join public.announcements a on a.academy_id = recs.academy_id and a.state = 'published'
    where x.announcement_id = a.id
      and x.kind = 'student'
      and x.recipient_key = recs.record_id
      and x.read_at is null
    returning 1
  )
  select count(*) into v_ann from upd_ann;

  with recs as (
    select record_id, academy_id from edra_private.my_student_inbox_records(p_academy_id)
  ),
  upd_notif as (
    update public.student_notifications n
    set read_at = v_stamp
    from recs
    where n.record_id = recs.record_id
      and n.academy_id = recs.academy_id
      and n.read_at is null
    returning 1
  )
  select count(*) into v_notif from upd_notif;

  return jsonb_build_object(
    'markedAnnouncements', v_ann,
    'markedNotifications', v_notif,
    'unread', public.student_inbox_unread(null)
  );
end $$;

-- Opens one published announcement for the signed-in student, marks read, and resolves any permitted linked class.
-- Never includes avatarPath or other reactors' identities.
create function public.open_my_student_announcement(p_academy_id uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r public.annual_student_records;
  a public.announcements;
  base jsonb;
  linked jsonb;
begin
  if auth.uid() is null or not edra_auth.session_allowed() or public.is_staff_account() then
    raise exception 'student_unavailable' using errcode = 'P0001';
  end if;
  if p_academy_id is null or p_id is null then
    return jsonb_build_object('state', 'unavailable');
  end if;

  r := edra_private.my_current_record(p_academy_id);
  if r.id is null or r.archived_at is not null then
    return jsonb_build_object('state', 'unavailable');
  end if;

  select a2.* into a
  from public.announcements a2
  join public.announcement_recipients x
    on x.announcement_id = a2.id and x.kind = 'student' and x.recipient_key = r.id
  where a2.id = p_id and a2.academy_id = p_academy_id;

  if not found then
    return jsonb_build_object('state', 'unavailable');
  end if;
  if a.state <> 'published' then
    return jsonb_build_object('state', 'withdrawn');
  end if;

  update public.announcement_recipients
  set read_at = clock_timestamp()
  where announcement_id = a.id and kind = 'student' and recipient_key = r.id and read_at is null;

  base := edra_private.announcement_recipient_json(a, 'student', r.id);
  linked := edra_private.student_announcement_linked_class(p_academy_id, r, a);

  return (base - 'author') || jsonb_build_object(
    'kind', 'announcement',
    'academyId', a.academy_id,
    'author', jsonb_build_object('name', base->'author'->'name'),
    'linkedClass', linked
  );
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 6. Push device lifecycle RPCs (authenticated students only).

create function public.register_student_push_device(
  p_platform text,
  p_provider text,
  p_token text,
  p_device_id text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := auth.uid();
  v_row public.student_push_devices;
begin
  if v_user_id is null or not edra_auth.session_allowed() or public.is_staff_account() then
    raise exception 'student_unavailable' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.student_profiles sp where sp.user_id = v_user_id) then
    raise exception 'student_unavailable' using errcode = 'P0001';
  end if;
  if p_platform is null or p_platform not in ('ios', 'android')
    or p_provider is null or p_provider not in ('apns', 'fcm', 'expo')
    or (p_provider <> 'expo' and not ((p_platform = 'ios' and p_provider = 'apns') or (p_platform = 'android' and p_provider = 'fcm')))
    or p_token is null or char_length(p_token) not between 16 and 512 or p_token ~ '[[:space:][:cntrl:]]'
    or p_device_id is null or char_length(p_device_id) not between 8 and 128 or p_device_id ~ '[[:space:][:cntrl:]]' then
    raise exception 'validation' using errcode = 'P0001';
  end if;

  -- Account switch / shared device: remove any prior owner's binding for this token (cascades queued deliveries).
  delete from public.student_push_devices
  where provider = p_provider and token = p_token and user_id <> v_user_id;

  insert into public.student_push_devices (user_id, platform, provider, token, device_id, updated_at)
  values (v_user_id, p_platform, p_provider, p_token, p_device_id, clock_timestamp())
  on conflict (user_id, device_id) do update
    set platform = excluded.platform,
        provider = excluded.provider,
        token = excluded.token,
        updated_at = excluded.updated_at
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'platform', v_row.platform,
    'provider', v_row.provider,
    'registeredAt', v_row.updated_at
  );
end $$;

create function public.unregister_student_push_device(p_device_id text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not edra_auth.session_allowed() then
    return false;
  end if;
  if p_device_id is null or char_length(p_device_id) not between 8 and 128 then
    raise exception 'validation' using errcode = 'P0001';
  end if;
  delete from public.student_push_devices
  where user_id = auth.uid() and device_id = p_device_id;
  return found;
end $$;

create function public.forget_student_push_devices() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if auth.uid() is null then
    return 0;
  end if;
  delete from public.student_push_devices where user_id = auth.uid();
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 7. Service-role push dispatch RPCs (lease, recheck current state & preferences, complete).

create function public.claim_student_notification_deliveries(
  p_limit integer default 20,
  p_providers text[] default array['apns', 'fcm', 'expo']::text[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_now timestamptz := clock_timestamp();
  v_out jsonb := '[]'::jsonb;
  rec record;
  v_title text;
  v_body text;
  v_deep_link text;
  v_eligible boolean;
begin
  if p_providers is null or cardinality(p_providers) = 0 then
    return v_out;
  end if;

  for rec in
    select d.id as delivery_id, d.user_id, d.academy_id, d.source_kind, d.source_id, d.category, d.attempts,
           dev.platform, dev.provider, dev.token, ac.name as academy_name
    from public.student_notification_deliveries d
    join public.student_push_devices dev on dev.id = d.device_id and dev.user_id = d.user_id
    join public.academies ac on ac.id = d.academy_id
    where (
        (d.status = 'pending' and d.next_attempt_at <= v_now)
        or (d.status = 'leased' and d.leased_until <= v_now)
      )
      and d.expires_at > v_now
      and d.attempts < 5
      and dev.provider = any(p_providers)
    order by d.next_attempt_at, d.id
    limit v_limit
    for update of d skip locked
  loop
    v_eligible := edra_private.student_push_category_enabled(rec.user_id, rec.category);
    v_title := null;
    v_body := null;
    v_deep_link := null;

    if v_eligible and rec.source_kind = 'announcement' then
      select a.title, left(regexp_replace(a.body, '\s+', ' ', 'g'), 180)
      into v_title, v_body
      from public.announcements a
      join public.announcement_recipients x on x.announcement_id = a.id and x.kind = 'student' and x.read_at is null
      join public.annual_student_records r on r.id = x.record_id and r.archived_at is null
      join public.academic_years y on y.id = r.academic_year_id and y.closed_at is null
      join public.academy_student_profiles p on p.id = r.academy_student_profile_id and p.user_id = rec.user_id
      where a.id = rec.source_id and a.academy_id = rec.academy_id and a.state = 'published'
      limit 1;

      if v_title is null then
        v_eligible := false;
      else
        v_deep_link := 'edra-student://announcements/' || rec.academy_id::text || '/' || rec.source_id::text;
      end if;
    elsif v_eligible and rec.source_kind = 'notification' then
      select n.title, edra_private.student_safe_preview(n.kind, n.preview)
      into v_title, v_body
      from public.student_notifications n
      join public.annual_student_records r on r.id = n.record_id and r.archived_at is null
      join public.academic_years y on y.id = r.academic_year_id and y.closed_at is null
      join public.academy_student_profiles p on p.id = r.academy_student_profile_id and p.user_id = rec.user_id
      left join public.student_preferences sp on sp.user_id = rec.user_id
      where n.id = rec.source_id
        and n.academy_id = rec.academy_id
        and n.read_at is null
        and (
          n.kind = 'result_published'
          or (
            y.student_learning_started_at is not null
            and not edra_private.student_access_suspended(r, p)
            and edra_private.offering_available(r.academy_id, r.level_id, r.track_id)
            and case n.kind
              when 'class_reminder' then
                r.participation_type = 'in_person'
                and coalesce(sp.class_reminder_minutes, 30) > 0
                and (
                  n.target_kind is null
                  or (
                    n.target_kind = 'session'
                    and exists (
                      select 1 from public.sessions s
                      where s.id = n.target_id and s.archived_at is null and s.started_at > v_now - interval '5 minutes'
                    )
                  )
                  or (
                    n.target_kind = 'schedule'
                    and (n.target_starts_at is null or n.target_starts_at > v_now - interval '5 minutes')
                    and exists (
                      select 1 from public.schedules sc
                      where sc.id = n.target_id and sc.archived_at is null
                    )
                  )
                )
              when 'assignment_due' then
                n.target_id is not null
                and exists (
                  select 1
                  from public.assignments x
                  left join public.assignment_recipients ar on ar.assignment_id = x.id and ar.annual_student_record_id = r.id
                  left join public.assignment_online_submissions online on online.assignment_id = x.id and online.record_id = r.id
                  where x.id = n.target_id
                    and x.state <> 'archived'
                    and x.due_at is not null
                    and x.due_at > v_now
                    and edra_private.assignment_ready(x.id)
                    and online.submitted_at is null
                    and coalesce(ar.work_status::text, 'not_received') not in ('submitted', 'late', 'excused')
                )
              when 'exam_opening' then
                n.target_id is not null
                and exists (
                  select 1
                  from public.exams z
                  left join public.exam_work w on w.exam_id = z.id and w.annual_student_record_id = r.id
                  where z.id = n.target_id
                    and z.archived_at is null
                    and edra_private.exam_phase(z, v_now) = 'open'
                    and w.accepted_submission_id is null
                    and edra_private.my_exam_discoverable(z, 'open', r.id)
                )
              when 'exam_closing' then
                n.target_id is not null
                and exists (
                  select 1
                  from public.exams z
                  left join public.exam_work w on w.exam_id = z.id and w.annual_student_record_id = r.id
                  where z.id = n.target_id
                    and z.archived_at is null
                    and edra_private.exam_phase(z, v_now) = 'open'
                    and w.accepted_submission_id is null
                    and edra_private.my_exam_discoverable(z, 'open', r.id)
                )
              when 'lesson_published' then
                n.target_id is not null
                and exists (
                  select 1 from public.content_lessons l
                  where l.id = n.target_id and l.state = 'published'
                )
              else false
            end
          )
        )
      limit 1;

      if v_title is null then
        v_eligible := false;
      else
        v_deep_link := 'edra-student://notifications';
      end if;
    end if;

    if not v_eligible then
      update public.student_notification_deliveries
      set status = 'skipped', leased_until = null, updated_at = v_now
      where id = rec.delivery_id;
    else
      update public.student_notification_deliveries
      set status = 'leased', leased_until = v_now + interval '2 minutes', updated_at = v_now
      where id = rec.delivery_id;

      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'deliveryId', rec.delivery_id,
        'platform', rec.platform,
        'provider', rec.provider,
        'token', rec.token,
        'category', rec.category,
        'title', left(v_title, 120),
        'body', left(coalesce(v_body, ''), 240),
        'academyName', rec.academy_name,
        'deepLink', v_deep_link
      ));
    end if;
  end loop;

  return v_out;
end $$;

create function public.complete_student_notification_delivery(
  p_delivery_id uuid,
  p_outcome text,
  p_status integer default null,
  p_retry_after integer default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.student_notification_deliveries;
  v_now timestamptz := clock_timestamp();
  v_delay integer;
begin
  select * into v_row from public.student_notification_deliveries where id = p_delivery_id for update;
  if not found then
    return;
  end if;

  if p_outcome = 'sent' then
    update public.student_notification_deliveries
    set status = 'sent', leased_until = null, last_status_code = p_status, updated_at = v_now
    where id = p_delivery_id;
  elsif p_outcome = 'gone' then
    delete from public.student_push_devices where id = v_row.device_id;
  elsif p_outcome = 'skipped' then
    update public.student_notification_deliveries
    set status = 'skipped', leased_until = null, last_status_code = p_status, updated_at = v_now
    where id = p_delivery_id;
  elsif p_outcome = 'retry' and v_row.attempts + 1 < 5 then
    v_delay := least(greatest(30 * power(2, v_row.attempts)::integer, coalesce(p_retry_after, 0)), 900);
    update public.student_notification_deliveries
    set status = 'pending',
        attempts = v_row.attempts + 1,
        leased_until = null,
        next_attempt_at = v_now + make_interval(secs => v_delay),
        last_status_code = p_status,
        updated_at = v_now
    where id = p_delivery_id;
  else
    update public.student_notification_deliveries
    set status = 'failed',
        attempts = v_row.attempts + 1,
        leased_until = null,
        last_status_code = p_status,
        updated_at = v_now
    where id = p_delivery_id;
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 8. Grants (default-deny; least privilege).

revoke all on function
  edra_private.student_push_category_enabled(uuid, text),
  edra_private.student_safe_preview(text, text),
  edra_private.my_student_inbox_records(uuid),
  edra_private.student_announcement_linked_class(uuid, public.annual_student_records, public.announcements),
  edra_private.enqueue_student_announcement_push(),
  edra_private.enqueue_student_notification_push(),
  edra_private.student_assignment_result_notify(),
  edra_private.student_exam_result_notify(),
  edra_private.student_lesson_published_notify()
from public, anon, authenticated;

revoke all on function
  public.student_inbox_unread(uuid),
  public.list_my_student_inbox(uuid, text, timestamptz, uuid, integer),
  public.mark_my_student_notification_read(uuid, uuid),
  public.mark_my_student_inbox_read(uuid),
  public.open_my_student_announcement(uuid, uuid),
  public.register_student_push_device(text, text, text, text),
  public.unregister_student_push_device(text),
  public.forget_student_push_devices()
from public, anon;

grant execute on function
  public.student_inbox_unread(uuid),
  public.list_my_student_inbox(uuid, text, timestamptz, uuid, integer),
  public.mark_my_student_notification_read(uuid, uuid),
  public.mark_my_student_inbox_read(uuid),
  public.open_my_student_announcement(uuid, uuid),
  public.register_student_push_device(text, text, text, text),
  public.unregister_student_push_device(text),
  public.forget_student_push_devices()
to authenticated;

revoke all on function
  public.generate_due_student_notifications(timestamptz, integer),
  public.claim_student_notification_deliveries(integer, text[]),
  public.complete_student_notification_delivery(uuid, text, integer, integer)
from public, anon, authenticated;

grant execute on function
  public.generate_due_student_notifications(timestamptz, integer),
  public.claim_student_notification_deliveries(integer, text[]),
  public.complete_student_notification_delivery(uuid, text, integer, integer)
to service_role;

commit;
