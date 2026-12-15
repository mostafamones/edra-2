-- Announcement records: an announcement references up to 10 academy records (sessions, schedules, lessons, assignments,
-- exams) the same way a concern message does. Staff see each record live through the concern record projection, so the
-- label, details and destination are current and an unreadable or removed record shows as unavailable. Students and
-- parents see only the label stored when the announcement was saved, never a staff destination.
--
-- Publication announcements: one attached lesson or assessment that students cannot see yet can hold the announcement
-- until it is released ("On publish"). The announcement stays a draft until then; the every-minute schedule run
-- promotes it once the record is released (a lesson's first publication, an attached assessment's lesson publication,
-- or a standalone exam's opening time) and publishes it with the usual authority, scope and audience checks as the
-- account that saved it. A failure becomes the ordinary failed state.
--
-- Linked classes are converted into session and schedule records. The legacy class columns are no longer written or
-- read; they are kept so published history is untouched.
begin;

create table public.announcement_records (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  academy_id uuid not null,
  position smallint not null check (position between 0 and 9),
  kind text not null check (kind in ('session', 'schedule', 'assignment', 'exam', 'content_lesson')),
  entity_id uuid not null,
  label text not null check (char_length(label) between 1 and 300),
  primary key (announcement_id, kind, entity_id),
  unique (announcement_id, position),
  foreign key (academy_id, announcement_id) references public.announcements (academy_id, id) on delete cascade
);
alter table public.announcement_records enable row level security;
revoke all on public.announcement_records from anon, authenticated;
-- No browser policies: records reach clients only inside announcement JSON.

alter table public.announcements
  add column publish_on_kind text check (publish_on_kind in ('assignment', 'exam', 'content_lesson')),
  add column publish_on_id uuid,
  add column publish_on_by uuid references public.profiles (id),
  add constraint announcements_publish_on_shape check (
    (publish_on_kind is null and publish_on_id is null and publish_on_by is null)
    or (publish_on_kind is not null and publish_on_id is not null and publish_on_by is not null and state = 'draft' and mode = 'students'));
create index announcements_publish_on on public.announcements (publish_on_kind, publish_on_id) where publish_on_id is not null;

insert into public.announcement_records (announcement_id, academy_id, position, kind, entity_id, label)
select a.id, a.academy_id, 0, case when a.class_session_id is not null then 'session' else 'schedule' end,
  coalesce(a.class_session_id, a.class_schedule_id), left(a.class_title, 300)
from public.announcements a where a.class_title is not null and coalesce(a.class_session_id, a.class_schedule_id) is not null;

-- Records of a published announcement are part of its history.
create function edra_private.guard_announcement_records() returns trigger
language plpgsql set search_path = '' as $$
declare target uuid := coalesce(new.announcement_id, old.announcement_id);
begin
  if exists (select 1 from public.announcements a where a.id = target and a.state in ('published', 'withdrawn')) then
    raise exception 'announcement_history' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;
create trigger announcement_records_history before insert or update or delete on public.announcement_records
  for each row execute function edra_private.guard_announcement_records();

-- Whether students can already see a record: a lesson once first published; an assessment attached to a lesson once that
-- lesson is; a standalone exam once it opens. Everything else counts as released.
create function edra_private.announcement_record_released(p_academy_id uuid, p_kind text, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'content_lesson' then coalesce((select l.state = 'published' or l.published_version > 0 from public.content_lessons l
      where l.academy_id = p_academy_id and l.id = p_id), true)
    when 'assignment' then coalesce((select l.state = 'published' or l.published_version > 0 from public.content_assessments c
      join public.content_lessons l on l.id = c.lesson_id and l.academy_id = c.academy_id
      where c.academy_id = p_academy_id and c.kind = 'assignment' and c.assessment_id = p_id), true)
    when 'exam' then coalesce((select l.state = 'published' or l.published_version > 0 from public.content_assessments c
      join public.content_lessons l on l.id = c.lesson_id and l.academy_id = c.academy_id
      where c.academy_id = p_academy_id and c.kind = 'exam' and c.assessment_id = p_id),
      (select x.opens_at is not null and x.opens_at <= clock_timestamp() from public.exams x where x.academy_id = p_academy_id and x.id = p_id), true)
    else true end;
$$;

-- Staff: each record live for the reader, with whether it can still hold the announcement until it is released.
create function edra_private.announcement_records_json(a public.announcements) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(edra_private.concern_record_json(r.academy_id, r.kind, r.entity_id)
    || jsonb_build_object('pending', r.kind in ('assignment', 'exam', 'content_lesson')
      and not edra_private.announcement_record_released(r.academy_id, r.kind, r.entity_id)) order by r.position), '[]'::jsonb)
  from public.announcement_records r where r.announcement_id = a.id;
$$;

-- Students and parents: the stored label and kind only.
create function edra_private.announcement_public_records_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', r.kind, 'id', r.entity_id, 'label', r.label) order by r.position), '[]'::jsonb)
  from public.announcement_records r where r.announcement_id = p_id;
$$;

create or replace function edra_private.announcement_recipient_json(a public.announcements, p_kind text, p_key uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'state', a.state, 'title', a.title, 'body', a.body, 'publishedAt', a.published_at, 'editedAt', a.edited_at,
    'academy', (select jsonb_build_object('name', ac.name, 'slug', ac.slug, 'icon', ac.icon, 'bannerArtwork', ac.banner_artwork, 'bannerColor', ac.banner_color)
      from public.academies ac where ac.id = a.academy_id),
    'context', (select jsonb_strip_nulls(jsonb_build_object('level', gl.name, 'group', g.name))
      from public.annual_student_records r left join public.global_levels gl on gl.id = r.level_id
      left join public.groups g on g.id = r.primary_group_id where r.id = p_key and p_kind <> 'staff'),
    'author', jsonb_build_object('name', edra_private.announcement_person(a.author_id), 'avatarPath', (select p.avatar_path from public.profiles p where p.id = a.author_id)),
    'records', edra_private.announcement_public_records_json(a.id),
    'read', (select x.read_at is not null from public.announcement_recipients x where x.announcement_id = a.id and x.kind = p_kind and x.recipient_key = p_key)
  ) || edra_private.announcement_reactions_json(a.id, p_kind, p_key);
$$;

create or replace function edra_private.announcement_item_json(a public.announcements, p_kind text, p_key uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'title', a.title, 'preview', left(regexp_replace(a.body, '\s+', ' ', 'g'), 160),
    'publishedAt', a.published_at, 'editedAt', a.edited_at, 'authorName', edra_private.announcement_person(a.author_id),
    'read', (select x.read_at is not null from public.announcement_recipients x where x.announcement_id = a.id and x.kind = p_kind and x.recipient_key = p_key),
    'records', edra_private.announcement_public_records_json(a.id));
$$;

create or replace function edra_private.announcement_staff_json(a public.announcements, p_user uuid, p_role public.academy_role) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'state', a.state, 'mode', a.mode, 'delivery', a.delivery, 'title', a.title, 'body', a.body, 'version', a.version,
    'revision', a.revision,
    'author', jsonb_build_object('id', a.author_id, 'name', edra_private.announcement_person(a.author_id),
      'avatarPath', (select p.avatar_path from public.profiles p where p.id = a.author_id)),
    'createdAt', a.created_at, 'updatedAt', a.updated_at, 'scheduledFor', a.scheduled_for, 'publishedAt', a.published_at,
    'editedAt', a.edited_at, 'editedBy', case when a.edited_by is not null then edra_private.announcement_person(a.edited_by) end,
    'withdrawnAt', a.withdrawn_at, 'withdrawnBy', case when a.withdrawn_by is not null then edra_private.announcement_person(a.withdrawn_by) end,
    'failure', a.failure, 'failedAt', a.failed_at,
    'targets', edra_private.announcement_targets_json(a.id),
    'records', edra_private.announcement_records_json(a),
    'publishOn', case when a.publish_on_id is not null then jsonb_build_object('kind', a.publish_on_kind, 'id', a.publish_on_id) end,
    'manages', manages,
    'recipients', case when a.state in ('published', 'withdrawn') then jsonb_build_object(
      'students', a.student_count, 'parents', a.parent_count, 'staff', a.staff_count,
      'read', case when manages or a.mode = 'staff' then (select jsonb_build_object(
        'students', count(*) filter (where r.kind = 'student' and r.read_at is not null),
        'parents', count(*) filter (where r.kind = 'parent' and r.read_at is not null),
        'staff', count(*) filter (where r.kind = 'staff' and r.read_at is not null))
        from public.announcement_recipients r where r.announcement_id = a.id) end) end,
    'received', exists (select 1 from public.announcement_recipients r where r.announcement_id = a.id and r.kind = 'staff' and r.recipient_key = p_user),
    'canSeeReactors', edra_private.announcement_sees_reactors(a, p_user, p_role),
    'revisions', case when manages then coalesce((select jsonb_agg(jsonb_build_object('revision', v.revision, 'title', v.title, 'body', v.body,
      'replacedAt', v.replaced_at, 'replacedBy', edra_private.announcement_person(v.replaced_by)) order by v.revision desc)
      from public.announcement_revisions v where v.announcement_id = a.id), '[]'::jsonb) else '[]'::jsonb end,
    'actions', jsonb_build_object(
      'edit', manages and a.state in ('draft', 'scheduled', 'failed'),
      'delete', manages and a.state in ('draft', 'scheduled', 'failed'),
      'cancelSchedule', manages and a.state in ('scheduled', 'failed'),
      'correct', manages and a.state = 'published',
      'withdraw', manages and a.state = 'published',
      'react', a.state = 'published' and a.mode = 'staff'
        and exists (select 1 from public.announcement_recipients r where r.announcement_id = a.id and r.kind = 'staff' and r.recipient_key = p_user))
  ) || edra_private.announcement_reactions_json(a.id, 'staff', p_user)
  from (select (edra_private.announcement_is_manager(p_role) or a.author_id = p_user) as manages) m;
$$;

-- Stores the composer input: text, mode, targets, records and the optional publication record. `class` is ignored.
create or replace function edra_private.announcement_store(p_id uuid, p_input jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.announcements;
  v_title text := btrim(coalesce(p_input->>'title', ''));
  v_body text := coalesce(p_input->>'body', '');
  v_mode text := p_input->>'mode';
  v_delivery text := nullif(p_input->>'delivery', '');
  targets jsonb := coalesce(p_input->'targets', '[]'::jsonb);
  refs jsonb := coalesce(p_input->'records', '[]'::jsonb);
  publish_on jsonb := p_input->'publishOn';
  t jsonb;
  pos integer := 0;
  label text;
  uid uuid;
begin
  select * into a from public.announcements x where x.id = p_id;
  if char_length(v_title) not between 1 and 150 or char_length(v_body) not between 1 and 5000 or btrim(v_body) = ''
    or v_mode is null or v_mode not in ('students', 'staff')
    or (v_mode = 'students' and (v_delivery is null or v_delivery not in ('students', 'parents', 'both')))
    or jsonb_typeof(targets) <> 'array' or jsonb_array_length(targets) > 100
    or jsonb_typeof(refs) <> 'array' or jsonb_array_length(refs) > 10
    or (publish_on is not null and jsonb_typeof(publish_on) not in ('object', 'null')) then
    perform edra_private.announcement_fail('validation');
  end if;
  if v_mode = 'staff' then v_delivery := null; end if;
  if jsonb_typeof(publish_on) = 'null' then publish_on := null; end if;

  delete from public.announcement_targets x where x.announcement_id = p_id;
  for t in select value from jsonb_array_elements(targets) loop
    if jsonb_typeof(t) <> 'object' or (t->>'kind') is null then perform edra_private.announcement_fail('validation'); end if;
    if (v_mode = 'staff') <> ((t->>'kind') = 'staff') then perform edra_private.announcement_fail('validation'); end if;
    uid := null;
    if (t->>'kind') not in ('academy', 'level', 'staff') then
      if (t->>'id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then perform edra_private.announcement_fail('validation'); end if;
      uid := (t->>'id')::uuid;
    end if;
    label := case t->>'kind'
      when 'academy' then 'Entire academy'
      when 'staff' then 'Staff'
      when 'level' then (select gl.name from public.academy_levels l join public.global_levels gl on gl.id = l.level_id
        where l.academy_id = a.academy_id and l.level_id = t->>'id')
      when 'group' then (select g.name from public.groups g where g.id = uid and g.academy_id = a.academy_id and g.academic_year_id = a.academic_year_id)
      when 'session' then (select coalesce(n.name, s.schedule_title) || ' · ' || to_char(s.started_at at time zone 'Africa/Cairo', 'DD Mon YYYY')
        from public.sessions s left join public.schedule_occurrence_names n on n.schedule_id = s.schedule_id
          and n.occurs_on = (s.started_at at time zone 'Africa/Cairo')::date
        where s.id = uid and s.academy_id = a.academy_id and s.academic_year_id = a.academic_year_id)
      when 'class' then (select s.title from public.schedules s where s.id = uid and s.academy_id = a.academy_id and s.academic_year_id = a.academic_year_id)
      when 'assignment' then (select x.title from public.assignments x where x.id = uid and x.academy_id = a.academy_id and x.academic_year_id = a.academic_year_id)
      when 'exam' then (select x.title from public.exams x where x.id = uid and x.academy_id = a.academy_id and x.academic_year_id = a.academic_year_id)
      when 'student' then (select r.full_name from public.annual_student_records r where r.id = uid and r.academy_id = a.academy_id and r.academic_year_id = a.academic_year_id)
    end;
    -- Unknown kinds and identifiers from another academy or year resolve to no label.
    if label is null then perform edra_private.announcement_fail('target_unavailable'); end if;
    insert into public.announcement_targets (announcement_id, academy_id, academic_year_id, position, kind, level_id, group_id, session_id,
      schedule_id, assignment_id, exam_id, record_id, label)
    values (p_id, a.academy_id, a.academic_year_id, pos, t->>'kind',
      case when t->>'kind' = 'level' then t->>'id' end,
      case when t->>'kind' = 'group' then uid end, case when t->>'kind' = 'session' then uid end,
      case when t->>'kind' = 'class' then uid end, case when t->>'kind' = 'assignment' then uid end,
      case when t->>'kind' = 'exam' then uid end, case when t->>'kind' = 'student' then uid end, left(label, 300))
    on conflict do nothing;
    pos := pos + 1;
  end loop;

  -- Records: distinct, well-formed and currently in this academy. Staff announcements take records too.
  delete from public.announcement_records x where x.announcement_id = p_id;
  pos := 0;
  for t in select value from jsonb_array_elements(refs) loop
    if jsonb_typeof(t) <> 'object' or (t->>'kind') is null or (t->>'kind') not in ('session', 'schedule', 'assignment', 'exam', 'content_lesson')
      or (t->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      perform edra_private.announcement_fail('validation');
    end if;
    uid := (t->>'id')::uuid;
    label := case t->>'kind'
      when 'session' then (select s.schedule_title from public.sessions s where s.academy_id = a.academy_id and s.id = uid)
      when 'schedule' then (select s.title from public.schedules s where s.academy_id = a.academy_id and s.id = uid)
      when 'assignment' then (select x.title from public.assignments x where x.academy_id = a.academy_id and x.id = uid)
      when 'exam' then (select x.title from public.exams x where x.academy_id = a.academy_id and x.id = uid)
      when 'content_lesson' then (select coalesce(nullif(btrim(c.draft->>'title'), ''), 'Untitled lesson') from public.content_lessons c
        where c.academy_id = a.academy_id and c.id = uid)
    end;
    if nullif(btrim(label), '') is null then perform edra_private.announcement_fail('record_unavailable'); end if;
    insert into public.announcement_records (announcement_id, academy_id, position, kind, entity_id, label)
    values (p_id, a.academy_id, pos, t->>'kind', uid, left(label, 300))
    on conflict do nothing;
    if found then pos := pos + 1; end if;
  end loop;

  if publish_on is not null then
    if v_mode <> 'students' or (publish_on->>'kind') is null or (publish_on->>'kind') not in ('assignment', 'exam', 'content_lesson')
      or (publish_on->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or not exists (select 1 from public.announcement_records r where r.announcement_id = p_id and r.kind = publish_on->>'kind'
        and r.entity_id = (publish_on->>'id')::uuid) then
      perform edra_private.announcement_fail('validation');
    end if;
    if edra_private.announcement_record_released(a.academy_id, publish_on->>'kind', (publish_on->>'id')::uuid) then
      perform edra_private.announcement_fail('record_released');
    end if;
  end if;

  update public.announcements x set title = v_title, body = v_body, mode = v_mode, delivery = v_delivery,
    class_session_id = null, class_schedule_id = null, class_occurs_on = null, class_starts_at = null,
    class_title = null, class_starts = null, class_ends = null,
    publish_on_kind = null, publish_on_id = null, publish_on_by = null
  where x.id = p_id;
  if publish_on is not null then
    update public.announcements x set publish_on_kind = publish_on->>'kind', publish_on_id = (publish_on->>'id')::uuid, publish_on_by = auth.uid()
    where x.id = p_id;
  end if;
end $$;

-- Saving with a publication record keeps a draft, checked now like a schedule and published when the record is released.
create or replace function public.save_announcement(p_academy_id uuid, p_id uuid, p_expected_version integer, p_input jsonb, p_action text,
  p_scheduled_for timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  role public.academy_role := edra_private.announcement_caller(p_academy_id);
  open_year uuid := edra_private.announcement_open_year(p_academy_id);
  a public.announcements;
  stamp timestamptz := clock_timestamp();
  waits boolean := p_input is not null and jsonb_typeof(p_input) = 'object' and jsonb_typeof(p_input->'publishOn') = 'object';
begin
  if p_id is null or p_action is null or p_action not in ('draft', 'schedule', 'publish') or p_input is null or jsonb_typeof(p_input) <> 'object'
    or (waits and p_action <> 'draft')
    or (p_action = 'schedule' and (p_scheduled_for is null or p_scheduled_for < stamp + interval '1 minute' or p_scheduled_for > stamp + interval '1 year')) then
    perform edra_private.announcement_fail('validation');
  end if;
  if not edra_private.announcement_is_manager(role) and not exists (select 1 from public.announcement_scopes s
      where s.academy_id = p_academy_id and s.academic_year_id = open_year and s.user_id = auth.uid()) then
    perform edra_private.announcement_fail('no_scope');
  end if;
  if p_expected_version is null then
    if open_year is null then perform edra_private.announcement_fail('year_closed'); end if;
    select * into a from public.announcements x where x.id = p_id;
    if found then
      -- A retried create: only the author's own row in this academy is returned.
      if a.academy_id <> p_academy_id or a.author_id <> auth.uid() then perform edra_private.announcement_fail('not_found'); end if;
      return edra_private.announcement_staff_json(a, auth.uid(), role);
    end if;
    insert into public.announcements (id, academy_id, academic_year_id, author_id, mode, delivery, title, body, created_at, updated_at)
    values (p_id, p_academy_id, open_year, auth.uid(), 'students', 'both', 'Draft', 'Draft', stamp, stamp);
  else
    a := edra_private.announcement_lock_managed(p_academy_id, p_id, p_expected_version);
    if a.state not in ('draft', 'scheduled', 'failed') then perform edra_private.announcement_fail('invalid_state'); end if;
    perform 1 from public.academic_years y where y.id = a.academic_year_id and y.closed_at is null;
    if not found then perform edra_private.announcement_fail('year_closed'); end if;
  end if;

  update public.announcements set state = 'draft', scheduled_for = null, scheduled_by = null, failure = null, failed_at = null
  where id = p_id;
  perform edra_private.announcement_store(p_id, p_input);
  update public.announcements set version = case when p_expected_version is null then 1 else version + 1 end, updated_at = stamp
  where id = p_id;
  select * into a from public.announcements x where x.id = p_id;

  if p_action = 'schedule' or a.publish_on_id is not null then
    perform edra_private.announcement_check(a, auth.uid());
    if not exists (select 1 from edra_private.announcement_audience(a)) then perform edra_private.announcement_fail('no_recipients'); end if;
  end if;
  if p_action = 'schedule' then
    update public.announcements set state = 'scheduled', scheduled_for = p_scheduled_for, scheduled_by = auth.uid() where id = p_id
    returning * into a;
  elsif p_action = 'publish' then
    a := edra_private.announcement_publish(p_id, auth.uid());
  end if;
  return edra_private.announcement_staff_json(a, auth.uid(), role);
end $$;

-- Due work: first promote drafts whose publication record is now released, then publish everything due.
create or replace function public.run_due_announcements(p_limit integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  due record;
  published integer := 0;
  failed integer := 0;
  reason text;
  stamp timestamptz := clock_timestamp();
begin
  update public.announcements a set state = 'scheduled', scheduled_for = stamp, scheduled_by = a.publish_on_by,
    publish_on_kind = null, publish_on_id = null, publish_on_by = null, version = a.version + 1, updated_at = stamp
  where a.id in (select w.id from public.announcements w where w.state = 'draft' and w.publish_on_id is not null
    and edra_private.announcement_record_released(w.academy_id, w.publish_on_kind, w.publish_on_id)
    order by w.updated_at, w.id limit 200 for update skip locked);

  for due in select a.id, a.scheduled_by from public.announcements a
    where a.state = 'scheduled' and a.scheduled_for <= clock_timestamp()
    order by a.scheduled_for, a.id limit least(greatest(coalesce(p_limit, 50), 1), 200)
    for update skip locked
  loop
    begin
      perform edra_private.announcement_publish(due.id, due.scheduled_by);
      published := published + 1;
    exception
      when sqlstate 'P0001' then
        reason := sqlerrm;
      update public.announcements set state = 'failed', failed_at = clock_timestamp(),
        failure = case when reason in ('author_unavailable', 'not_permitted', 'no_scope', 'audience_rejected', 'target_unavailable',
          'no_recipients', 'year_closed') then reason else 'validation' end, version = version + 1, updated_at = clock_timestamp()
      where id = due.id and state = 'scheduled';
        failed := failed + 1;
      -- An unexpected error leaves it scheduled for the next run; other due announcements still publish.
      when others then null;
    end;
  end loop;
  return jsonb_build_object('published', published, 'failed', failed);
end $$;

-- The composer opened from a session or a schedule occurrence: that session or schedule as a record, and its own
-- students as the audience (its group, or its grade, falling back to the session roster or schedule class audience).
create or replace function public.announcement_class_prefill(p_academy_id uuid, p_session_id uuid, p_schedule_id uuid, p_date date, p_time text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  role public.academy_role := edra_private.announcement_caller(p_academy_id);
  open_year uuid := edra_private.announcement_open_year(p_academy_id);
  se public.sessions;
  sc public.schedules;
  title text;
begin
  if p_session_id is not null then
    select * into se from public.sessions s where s.id = p_session_id and s.academy_id = p_academy_id and s.academic_year_id = open_year and s.archived_at is null;
    if not found then return null; end if;
    title := coalesce((select n.name from public.schedule_occurrence_names n where n.schedule_id = se.schedule_id
      and n.occurs_on = (se.started_at at time zone 'Africa/Cairo')::date), se.schedule_title);
    return jsonb_build_object(
      'target', case
        when se.audience = 'group' and se.group_id is not null then jsonb_build_object('kind', 'group', 'id', se.group_id,
          'label', coalesce((select g.name from public.groups g where g.id = se.group_id), se.group_name))
        when se.audience = 'level' then jsonb_build_object('kind', 'level', 'id', se.level_id,
          'label', (select gl.name from public.global_levels gl where gl.id = se.level_id))
        else jsonb_build_object('kind', 'session', 'id', se.id, 'label', title || ' · ' || to_char(se.started_at at time zone 'Africa/Cairo', 'DD Mon YYYY'))
      end,
      'records', jsonb_build_array(edra_private.concern_record_json(p_academy_id, 'session', se.id) || jsonb_build_object('pending', false)));
  end if;
  if p_schedule_id is null then return null; end if;
  select * into sc from public.schedules s where s.id = p_schedule_id and s.academy_id = p_academy_id and s.academic_year_id = open_year and s.archived_at is null;
  if not found then return null; end if;
  return jsonb_build_object(
    'target', case
      when sc.audience = 'group' then jsonb_build_object('kind', 'group', 'id', sc.group_id, 'label', (select g.name from public.groups g where g.id = sc.group_id))
      when sc.audience = 'level' then jsonb_build_object('kind', 'level', 'id', sc.level_id, 'label', (select gl.name from public.global_levels gl where gl.id = sc.level_id))
      else jsonb_build_object('kind', 'class', 'id', sc.id, 'label', sc.title)
    end,
    'records', jsonb_build_array(edra_private.concern_record_json(p_academy_id, 'schedule', sc.id) || jsonb_build_object('pending', false)));
end $$;

-- Records to attach: this academy's open-year sessions, schedules, assignments and exams and its lessons, not archived,
-- interleaved by relevance like the concern record search. `pending` marks a lesson or assessment students cannot see yet.
create function public.announcement_record_search(p_academy_id uuid, p_query text, p_offset integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  role public.academy_role := edra_private.announcement_caller(p_academy_id);
  open_year uuid := edra_private.announcement_open_year(p_academy_id);
  needle text := lower(btrim(coalesce(p_query, '')));
  page jsonb;
begin
  if char_length(needle) > 100 or p_offset is null or p_offset < 0 then perform edra_private.announcement_fail('validation'); end if;
  with entities(kind, id, title, context, stamp, priority) as (
    select 'session'::text, s.id, s.schedule_title, s.group_name, s.started_at, 1
      from public.sessions s where s.academy_id = p_academy_id and s.academic_year_id = open_year and s.archived_at is null
    union all select 'schedule', s.id, s.title, s.location, null::timestamptz, 2
      from public.schedules s where s.academy_id = p_academy_id and s.academic_year_id = open_year and s.archived_at is null
    union all select 'assignment', a.id, a.title, l.name, a.created_at, 3
      from public.assignments a left join public.global_levels l on l.id = a.level_id
      where a.academy_id = p_academy_id and a.academic_year_id = open_year and a.archived_at is null
    union all select 'exam', x.id, x.title, l.name, x.created_at, 4
      from public.exams x left join public.global_levels l on l.id = x.level_id
      where x.academy_id = p_academy_id and x.academic_year_id = open_year and x.archived_at is null
    union all select 'content_lesson', c.id, coalesce(nullif(btrim(c.draft->>'title'), ''), 'Untitled lesson'), null, c.updated_at, 5
      from public.content_lessons c where c.academy_id = p_academy_id and c.state <> 'archived'
  ), matches as (
    select e.*, case when lower(title) = needle then 0 when starts_with(lower(title), needle) then 1
      when strpos(lower(title), needle) > 0 then 2 else 3 end as relevance
    from entities e where strpos(lower(concat_ws(' ', title, context)), needle) > 0
  ), ranked as (
    select m.*, row_number() over (partition by relevance, kind order by stamp desc nulls last, title, id) as pos from matches m
  ), batch as (
    select * from ranked order by relevance, pos, priority limit 37 offset p_offset
  ), visible as (
    select * from batch order by relevance, pos, priority limit 36
  )
  select jsonb_build_object('items', coalesce(jsonb_agg(
    edra_private.concern_record_json(p_academy_id, kind, id) || jsonb_build_object('pending', kind in ('assignment', 'exam', 'content_lesson')
      and not edra_private.announcement_record_released(p_academy_id, kind, id))
    order by relevance, pos, priority), '[]'::jsonb), 'hasMore', (select count(*) > 36 from batch))
  into page from visible;
  return page;
end $$;

revoke all on function edra_private.guard_announcement_records(), edra_private.announcement_record_released(uuid, text, uuid),
  edra_private.announcement_records_json(public.announcements), edra_private.announcement_public_records_json(uuid)
  from public, anon, authenticated;
revoke all on function public.announcement_record_search(uuid, text, integer) from public, anon;
grant execute on function public.announcement_record_search(uuid, text, integer) to authenticated;

commit;
