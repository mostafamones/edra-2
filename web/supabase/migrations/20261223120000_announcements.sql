-- Announcements: academy communications authored by staff, delivered to students (learning portal), parents (their
-- private report) or staff (internal). Product authority: docs/product/domains/announcements.md.
--
-- Lifecycle: draft -> scheduled -> published -> withdrawn; a scheduled announcement that can no longer publish
-- (author authority, audience or year changed) becomes failed with a reason and can be corrected and rescheduled.
-- Publication resolves the audience from current data and freezes one recipient row per (announcement, kind,
-- record or account) in the same transaction; it runs once per announcement under a row lock, so retries and
-- concurrent cron workers cannot duplicate it. Recipient history never grants access: every recipient read rechecks
-- the current record/report/membership. Published content is corrected in place with the previous text kept in
-- announcement_revisions; published announcements are withdrawn, never deleted. Reactions: one per recipient,
-- only while published. Instructors publish only within announcement_scopes assigned by management.
--
-- Browsers have no table grants; every read and write goes through the functions below, which recheck the caller.
begin;

-- ---------------------------------------------------------------------------------------------------------------
-- Tables

create table public.announcement_scopes (
  id uuid primary key default gen_random_uuid(),
  academy_id uuid not null,
  academic_year_id uuid not null,
  user_id uuid not null,
  level_id text,
  group_id uuid,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (academy_id, user_id) references public.academy_memberships (academy_id, user_id) on delete cascade,
  foreign key (academy_id, academic_year_id) references public.academic_years (academy_id, id),
  foreign key (academy_id, level_id) references public.academy_levels (academy_id, level_id),
  foreign key (academy_id, academic_year_id, group_id) references public.groups (academy_id, academic_year_id, id),
  constraint announcement_scopes_one_target check ((level_id is null) <> (group_id is null))
);
create unique index announcement_scopes_unique on public.announcement_scopes
  (academy_id, academic_year_id, user_id, coalesce(level_id, ''), coalesce(group_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table public.announcements (
  id uuid primary key,
  academy_id uuid not null,
  academic_year_id uuid not null,
  author_id uuid not null references public.profiles (id),
  mode text not null check (mode in ('students', 'staff')),
  delivery text check (delivery in ('students', 'parents', 'both')),
  title text not null check (char_length(title) between 1 and 150 and title = btrim(title)),
  body text not null check (char_length(body) between 1 and 5000 and btrim(body) <> ''),
  state text not null default 'draft' check (state in ('draft', 'scheduled', 'failed', 'published', 'withdrawn')),
  scheduled_for timestamptz,
  scheduled_by uuid references public.profiles (id),
  failure text check (failure in ('author_unavailable', 'not_permitted', 'no_scope', 'audience_rejected', 'target_unavailable',
    'no_recipients', 'year_closed', 'validation')),
  failed_at timestamptz,
  published_at timestamptz,
  published_by uuid references public.profiles (id),
  revision integer not null default 1 check (revision >= 1),
  edited_at timestamptz,
  edited_by uuid references public.profiles (id),
  withdrawn_at timestamptz,
  withdrawn_by uuid references public.profiles (id),
  class_session_id uuid,
  class_schedule_id uuid,
  class_occurs_on date,
  class_starts_at time without time zone,
  class_title text check (class_title is null or char_length(class_title) between 1 and 200),
  class_starts timestamptz,
  class_ends timestamptz,
  student_count integer not null default 0 check (student_count >= 0),
  parent_count integer not null default 0 check (parent_count >= 0),
  staff_count integer not null default 0 check (staff_count >= 0),
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (academy_id, id),
  foreign key (academy_id, academic_year_id) references public.academic_years (academy_id, id),
  -- No foreign key to sessions: a deleted session leaves the announcement intact with its class shown as unavailable.
  foreign key (academy_id, academic_year_id, class_schedule_id) references public.schedules (academy_id, academic_year_id, id),
  constraint announcements_delivery_shape check ((mode = 'students') = (delivery is not null)),
  constraint announcements_state_shape check (
    (state = 'draft' and scheduled_for is null and failure is null and published_at is null and withdrawn_at is null)
    or (state = 'scheduled' and scheduled_for is not null and scheduled_by is not null and failure is null and published_at is null and withdrawn_at is null)
    or (state = 'failed' and scheduled_for is not null and failure is not null and failed_at is not null and published_at is null and withdrawn_at is null)
    or (state = 'published' and published_at is not null and published_by is not null and failure is null and withdrawn_at is null)
    or (state = 'withdrawn' and published_at is not null and withdrawn_at is not null and withdrawn_by is not null)
  ),
  constraint announcements_class_shape check (
    (class_session_id is null and class_schedule_id is null and class_occurs_on is null and class_starts_at is null
      and class_title is null and class_starts is null and class_ends is null)
    or (class_session_id is not null and class_schedule_id is null and class_occurs_on is null and class_starts_at is null
      and class_title is not null and class_starts is not null)
    or (class_session_id is null and class_schedule_id is not null and class_occurs_on is not null and class_starts_at is not null
      and class_title is not null and class_starts is not null)
  )
);
create index announcements_academy_list on public.announcements (academy_id, academic_year_id, state, published_at desc, id);
create index announcements_author_list on public.announcements (academy_id, author_id, updated_at desc, id);
create index announcements_due on public.announcements (scheduled_for) where state = 'scheduled';

create table public.announcement_targets (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  academy_id uuid not null,
  academic_year_id uuid not null,
  position smallint not null check (position between 0 and 99),
  kind text not null check (kind in ('academy', 'level', 'group', 'session', 'class', 'assignment', 'exam', 'student', 'staff')),
  level_id text,
  group_id uuid,
  session_id uuid,
  schedule_id uuid,
  assignment_id uuid,
  exam_id uuid,
  record_id uuid,
  label text not null check (char_length(label) between 1 and 300),
  primary key (announcement_id, position),
  foreign key (academy_id, announcement_id) references public.announcements (academy_id, id) on delete cascade,
  foreign key (academy_id, level_id) references public.academy_levels (academy_id, level_id),
  foreign key (academy_id, academic_year_id, group_id) references public.groups (academy_id, academic_year_id, id),
  foreign key (academy_id, academic_year_id, schedule_id) references public.schedules (academy_id, academic_year_id, id),
  foreign key (academy_id, academic_year_id, assignment_id) references public.assignments (academy_id, academic_year_id, id),
  foreign key (academy_id, academic_year_id, exam_id) references public.exams (academy_id, academic_year_id, id),
  foreign key (academy_id, academic_year_id, record_id) references public.annual_student_records (academy_id, academic_year_id, id),
  constraint announcement_targets_shape check (
    num_nonnulls(level_id, group_id, session_id, schedule_id, assignment_id, exam_id, record_id) = case when kind in ('academy', 'staff') then 0 else 1 end
    and (kind <> 'level' or level_id is not null) and (kind <> 'group' or group_id is not null)
    and (kind <> 'session' or session_id is not null) and (kind <> 'class' or schedule_id is not null)
    and (kind <> 'assignment' or assignment_id is not null) and (kind <> 'exam' or exam_id is not null)
    and (kind <> 'student' or record_id is not null)
  )
);
create unique index announcement_targets_unique on public.announcement_targets (announcement_id, kind,
  coalesce(level_id, ''), coalesce(group_id, session_id, schedule_id, assignment_id, exam_id, record_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table public.announcement_recipients (
  announcement_id uuid not null,
  academy_id uuid not null,
  kind text not null check (kind in ('student', 'parent', 'staff')),
  recipient_key uuid not null,
  record_id uuid references public.annual_student_records (id),
  user_id uuid references public.profiles (id),
  read_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  primary key (announcement_id, kind, recipient_key),
  foreign key (academy_id, announcement_id) references public.announcements (academy_id, id),
  constraint announcement_recipients_identity check (
    (kind in ('student', 'parent') and record_id is not null and user_id is null and recipient_key = record_id)
    or (kind = 'staff' and user_id is not null and record_id is null and recipient_key = user_id)
  )
);
create index announcement_recipients_inbox on public.announcement_recipients (kind, recipient_key, announcement_id);
create index announcement_recipients_unread on public.announcement_recipients (kind, recipient_key) where read_at is null;

create table public.announcement_reactions (
  announcement_id uuid not null,
  academy_id uuid not null,
  kind text not null,
  recipient_key uuid not null,
  emoji text not null check (char_length(emoji) between 1 and 16 and emoji !~ '[[:space:][:cntrl:]]'),
  reacted_at timestamptz not null default clock_timestamp(),
  primary key (announcement_id, kind, recipient_key),
  foreign key (announcement_id, kind, recipient_key) references public.announcement_recipients (announcement_id, kind, recipient_key),
  foreign key (academy_id, announcement_id) references public.announcements (academy_id, id)
);
create index announcement_reactions_counts on public.announcement_reactions (announcement_id, emoji);

create table public.announcement_revisions (
  announcement_id uuid not null,
  academy_id uuid not null,
  revision integer not null check (revision >= 1),
  title text not null,
  body text not null,
  replaced_at timestamptz not null default clock_timestamp(),
  replaced_by uuid not null references public.profiles (id),
  primary key (announcement_id, revision),
  foreign key (academy_id, announcement_id) references public.announcements (academy_id, id)
);

alter table public.announcement_scopes enable row level security;
alter table public.announcements enable row level security;
alter table public.announcement_targets enable row level security;
alter table public.announcement_recipients enable row level security;
alter table public.announcement_reactions enable row level security;
alter table public.announcement_revisions enable row level security;
revoke all on public.announcement_scopes, public.announcements, public.announcement_targets, public.announcement_recipients,
  public.announcement_reactions, public.announcement_revisions from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- History guards

-- Published announcements are never deleted; their audience, recipients and reactions history stay.
create function edra_private.guard_announcement_history() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.state in ('published', 'withdrawn') then raise exception 'announcement_history' using errcode = 'P0001'; end if;
    return old;
  end if;
  if old.state in ('published', 'withdrawn') and (
    new.mode, new.delivery, new.academy_id, new.academic_year_id, new.author_id, new.published_at, new.published_by,
    new.class_session_id, new.class_schedule_id, new.class_occurs_on, new.class_starts_at, new.student_count, new.parent_count, new.staff_count
  ) is distinct from (
    old.mode, old.delivery, old.academy_id, old.academic_year_id, old.author_id, old.published_at, old.published_by,
    old.class_session_id, old.class_schedule_id, old.class_occurs_on, old.class_starts_at, old.student_count, old.parent_count, old.staff_count
  ) then raise exception 'announcement_history' using errcode = 'P0001'; end if;
  if old.state = 'withdrawn' and new.state <> 'withdrawn' then raise exception 'announcement_history' using errcode = 'P0001'; end if;
  if old.state = 'published' and new.state not in ('published', 'withdrawn') then raise exception 'announcement_history' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger announcements_history before update or delete on public.announcements
  for each row execute function edra_private.guard_announcement_history();

-- Targets of a published announcement are its frozen audience description.
create function edra_private.guard_announcement_targets() returns trigger
language plpgsql set search_path = '' as $$
declare target uuid := coalesce(new.announcement_id, old.announcement_id);
begin
  if exists (select 1 from public.announcements a where a.id = target and a.state in ('published', 'withdrawn')) then
    raise exception 'announcement_history' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;
create trigger announcement_targets_history before insert or update or delete on public.announcement_targets
  for each row execute function edra_private.guard_announcement_targets();

-- Recipients are frozen at publication: only read_at may change, and nothing is removed.
create function edra_private.guard_announcement_recipients() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'announcement_history' using errcode = 'P0001'; end if;
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.announcements a where a.id = new.announcement_id and a.state = 'published' and a.published_at = new.created_at) then
      raise exception 'announcement_history' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if (new.announcement_id, new.academy_id, new.kind, new.recipient_key, new.record_id, new.user_id, new.created_at)
    is distinct from (old.announcement_id, old.academy_id, old.kind, old.recipient_key, old.record_id, old.user_id, old.created_at)
    or (old.read_at is not null and new.read_at is distinct from old.read_at
      and not (new.read_at is null and current_setting('edra.announcement_fixture', true) = old.announcement_id::text)) then
    raise exception 'announcement_history' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger announcement_recipients_history before insert or update or delete on public.announcement_recipients
  for each row execute function edra_private.guard_announcement_recipients();

-- Reactions exist only on published (not withdrawn) announcements.
create function edra_private.guard_announcement_reactions() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.announcements a where a.id = coalesce(new.announcement_id, old.announcement_id) and a.state = 'published') then
    raise exception 'withdrawn' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;
create trigger announcement_reactions_published before insert or update or delete on public.announcement_reactions
  for each row execute function edra_private.guard_announcement_reactions();

create function edra_private.guard_announcement_revisions() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'announcement_history' using errcode = 'P0001'; end $$;
create trigger announcement_revisions_append_only before update or delete on public.announcement_revisions
  for each row execute function edra_private.guard_announcement_revisions();

-- ---------------------------------------------------------------------------------------------------------------
-- Authority, audience and projection helpers

create function edra_private.announcement_fail(p_code text) returns void
language plpgsql set search_path = '' as $$
begin raise exception using errcode = 'P0001', message = p_code; end $$;

-- An account's active (unsuspended) role in an academy, or null.
create function edra_private.announcement_role(p_academy_id uuid, p_user_id uuid) returns public.academy_role
language sql stable security definer set search_path = '' as $$
  select m.role from public.academy_memberships m
  where m.academy_id = p_academy_id and m.user_id = p_user_id and m.suspended_at is null;
$$;

create function edra_private.announcement_is_manager(p_role public.academy_role) returns boolean
language sql immutable set search_path = '' as $$ select p_role in ('owner', 'head_admin', 'admin') $$;

-- The caller (session checked) as an active member, or an error.
create function edra_private.announcement_caller(p_academy_id uuid) returns public.academy_role
language plpgsql stable security definer set search_path = '' as $$
declare role public.academy_role;
begin
  if auth.uid() is null or not edra_auth.session_allowed() then perform edra_private.announcement_fail('forbidden'); end if;
  role := edra_private.announcement_role(p_academy_id, auth.uid());
  if role is null then perform edra_private.announcement_fail('forbidden'); end if;
  return role;
end $$;

create function edra_private.announcement_open_year(p_academy_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select y.id from public.academic_years y where y.academy_id = p_academy_id and y.closed_at is null;
$$;

create function edra_private.announcement_person(p_user_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(btrim(p.display_name), ''), nullif(btrim(p.full_name), ''), 'Staff') from public.profiles p where p.id = p_user_id;
$$;

-- Whether the instructor's assigned scope covers one student record (grade: the record's level; group: its current group).
create function edra_private.announcement_scope_covers(p_user_id uuid, p_record public.annual_student_records) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.announcement_scopes s
    where s.academy_id = p_record.academy_id and s.academic_year_id = p_record.academic_year_id and s.user_id = p_user_id
      and (s.level_id = p_record.level_id or (s.group_id is not null and s.group_id = p_record.primary_group_id)));
$$;

-- Eligible annual records of one student-based target, using each domain's current audience rule.
create function edra_private.announcement_target_records(p_target public.announcement_targets) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select r.id from public.annual_student_records r
  where r.academy_id = p_target.academy_id and r.academic_year_id = p_target.academic_year_id and r.archived_at is null
    and case p_target.kind
      when 'academy' then true
      when 'level' then r.level_id = p_target.level_id
      when 'group' then r.primary_group_id = p_target.group_id
        and exists (select 1 from public.groups g where g.id = p_target.group_id and g.archived_at is null)
      when 'student' then r.id = p_target.record_id
      -- An actual session: its expected roster.
      when 'session' then exists (select 1 from public.session_roster_entries e join public.sessions s on s.id = e.session_id
        where e.session_id = p_target.session_id and e.annual_student_record_id = r.id and e.origin = 'expected' and s.archived_at is null)
      -- An upcoming class of a schedule: the session roster rule (current in-person records matching its audience).
      when 'class' then exists (select 1 from public.schedules sc where sc.id = p_target.schedule_id and sc.archived_at is null
        and r.participation_type = 'in_person'
        and case sc.audience
          when 'group' then sc.group_id = r.primary_group_id
          when 'level' then sc.level_id = r.level_id
          when 'program' then sc.level_id = r.level_id and sc.track_id = r.track_id
        end)
      when 'assignment' then exists (select 1 from public.assignments a where a.id = p_target.assignment_id and a.state <> 'archived')
        and r.id in (select x.annual_student_record_id from edra_private.assignment_roster(p_target.assignment_id) x)
      when 'exam' then exists (select 1 from public.exams z where z.id = p_target.exam_id and z.archived_at is null)
        and r.id in (select edra_private.exam_audience_records(p_target.exam_id))
      else false
    end;
$$;

-- Validates who may publish this announcement's audience now. p_actor is the publishing account.
create function edra_private.announcement_check(p_announcement public.announcements, p_actor uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  role public.academy_role := edra_private.announcement_role(p_announcement.academy_id, p_actor);
  t public.announcement_targets;
  targets integer;
begin
  if role is null or edra_private.announcement_role(p_announcement.academy_id, p_announcement.author_id) is null then
    perform edra_private.announcement_fail('author_unavailable');
  end if;
  if not exists (select 1 from public.academic_years y where y.id = p_announcement.academic_year_id and y.closed_at is null) then
    perform edra_private.announcement_fail('year_closed');
  end if;
  select count(*) into targets from public.announcement_targets x where x.announcement_id = p_announcement.id;
  if targets = 0 then perform edra_private.announcement_fail('validation'); end if;

  if p_announcement.mode = 'staff' then
    if not edra_private.announcement_is_manager(role) then perform edra_private.announcement_fail('not_permitted'); end if;
    if exists (select 1 from public.announcement_targets x where x.announcement_id = p_announcement.id and x.kind <> 'staff') then
      perform edra_private.announcement_fail('validation');
    end if;
    return;
  end if;

  -- Every named target must still exist and be usable in the year.
  for t in select * from public.announcement_targets x where x.announcement_id = p_announcement.id order by x.position loop
    if t.kind = 'staff'
      or (t.kind = 'group' and not exists (select 1 from public.groups g where g.id = t.group_id and g.archived_at is null))
      or (t.kind = 'session' and not exists (select 1 from public.sessions s where s.id = t.session_id and s.archived_at is null))
      or (t.kind = 'class' and not exists (select 1 from public.schedules s where s.id = t.schedule_id and s.archived_at is null))
      or (t.kind = 'assignment' and not exists (select 1 from public.assignments a where a.id = t.assignment_id and a.state <> 'archived'))
      or (t.kind = 'exam' and not exists (select 1 from public.exams z where z.id = t.exam_id and z.archived_at is null and z.audience is not null))
      or (t.kind = 'student' and not exists (select 1 from public.annual_student_records r where r.id = t.record_id and r.archived_at is null)) then
      perform edra_private.announcement_fail('target_unavailable');
    end if;
  end loop;

  if edra_private.announcement_is_manager(role) then return; end if;

  -- Instructors: only within their assigned scope; an unauthorized audience is rejected, never trimmed.
  if not exists (select 1 from public.announcement_scopes s where s.academy_id = p_announcement.academy_id
      and s.academic_year_id = p_announcement.academic_year_id and s.user_id = p_actor) then
    perform edra_private.announcement_fail('no_scope');
  end if;
  for t in select * from public.announcement_targets x where x.announcement_id = p_announcement.id order by x.position loop
    if t.kind = 'academy' then perform edra_private.announcement_fail('not_permitted'); end if;
    if t.kind = 'level' and not exists (select 1 from public.announcement_scopes s where s.academy_id = t.academy_id
        and s.academic_year_id = t.academic_year_id and s.user_id = p_actor and s.level_id = t.level_id) then
      perform edra_private.announcement_fail('audience_rejected');
    end if;
    if t.kind = 'group' and not exists (select 1 from public.announcement_scopes s join public.groups g on g.id = t.group_id
        where s.academy_id = t.academy_id and s.academic_year_id = t.academic_year_id and s.user_id = p_actor
          and (s.group_id = g.id or s.level_id = g.level_id)) then
      perform edra_private.announcement_fail('audience_rejected');
    end if;
    if exists (select 1 from edra_private.announcement_target_records(t) x join public.annual_student_records r on r.id = x
        where not edra_private.announcement_scope_covers(p_actor, r)) then
      perform edra_private.announcement_fail('audience_rejected');
    end if;
  end loop;
end $$;

-- The deduplicated recipients this announcement would reach from current data.
create function edra_private.announcement_audience(p_announcement public.announcements)
returns table (kind text, recipient_key uuid)
language sql stable security definer set search_path = '' as $$
  with records as (
    select distinct x.id from public.announcement_targets t
    cross join lateral edra_private.announcement_target_records(t) x(id)
    where t.announcement_id = p_announcement.id and p_announcement.mode = 'students'
  )
  select 'student', id from records where p_announcement.delivery in ('students', 'both')
  union all
  select 'parent', id from records where p_announcement.delivery in ('parents', 'both')
  union all
  select 'staff', m.user_id from public.academy_memberships m
  where p_announcement.mode = 'staff' and m.academy_id = p_announcement.academy_id and m.suspended_at is null
    and m.user_id <> p_announcement.author_id
    and exists (select 1 from public.announcement_targets t where t.announcement_id = p_announcement.id and t.kind = 'staff');
$$;

create function edra_private.announcement_counts(p_announcement public.announcements) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'students', count(*) filter (where a.kind = 'student'),
    'parents', count(*) filter (where a.kind = 'parent'),
    'staff', count(*) filter (where a.kind = 'staff'))
  from edra_private.announcement_audience(p_announcement) a;
$$;

-- Publishes a locked, unpublished announcement now as p_actor. Raises the reason when it cannot.
create function edra_private.announcement_publish(p_id uuid, p_actor uuid) returns public.announcements
language plpgsql security definer set search_path = '' as $$
declare
  a public.announcements;
  stamp timestamptz := clock_timestamp();
  kinds text[];
  keys uuid[];
begin
  select * into a from public.announcements x where x.id = p_id for update;
  if not found or a.state not in ('draft', 'scheduled', 'failed') then perform edra_private.announcement_fail('invalid_state'); end if;
  perform 1 from public.academic_years y where y.id = a.academic_year_id and y.closed_at is null for share;
  perform edra_private.announcement_check(a, p_actor);
  -- Lock the resolved records so a concurrent placement change cannot interleave with the snapshot.
  select array_agg(x.kind order by x.kind, x.recipient_key), array_agg(x.recipient_key order by x.kind, x.recipient_key)
    into kinds, keys from edra_private.announcement_audience(a) x;
  if coalesce(cardinality(keys), 0) = 0 then perform edra_private.announcement_fail('no_recipients'); end if;
  perform 1 from public.annual_student_records r where r.id = any (keys) order by r.id for share;
  update public.announcements x set state = 'published', published_at = stamp, published_by = p_actor, failure = null, failed_at = null,
    version = x.version + 1, updated_at = stamp,
    student_count = (select count(*) from unnest(kinds) k where k = 'student'),
    parent_count = (select count(*) from unnest(kinds) k where k = 'parent'),
    staff_count = (select count(*) from unnest(kinds) k where k = 'staff')
  where x.id = a.id returning * into a;
  insert into public.announcement_recipients (announcement_id, academy_id, kind, recipient_key, record_id, user_id, created_at)
  select a.id, a.academy_id, u.kind, u.recipient_key, case when u.kind = 'staff' then null else u.recipient_key end,
    case when u.kind = 'staff' then u.recipient_key end, stamp
  from unnest(kinds, keys) u(kind, recipient_key);
  return a;
end $$;

-- Aggregate reaction counts (never identities) and the viewer's own reaction.
create function edra_private.announcement_reactions_json(p_id uuid, p_kind text, p_key uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'reactions', coalesce((select jsonb_agg(jsonb_build_object('emoji', c.emoji, 'count', c.total) order by c.total desc, c.first, c.emoji)
      from (select x.emoji, count(*) as total, min(x.reacted_at) as first from public.announcement_reactions x where x.announcement_id = p_id group by x.emoji) c), '[]'::jsonb),
    'myReaction', (select x.emoji from public.announcement_reactions x where x.announcement_id = p_id and x.kind = p_kind and x.recipient_key = p_key));
$$;

create function edra_private.announcement_class_json(a public.announcements) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when a.class_title is null then null else jsonb_build_object(
    'title', a.class_title, 'startsAt', a.class_starts, 'endsAt', a.class_ends,
    'sessionId', a.class_session_id, 'scheduleId', a.class_schedule_id, 'occursOn', a.class_occurs_on,
    'available', case when a.class_session_id is not null
      then exists (select 1 from public.sessions s where s.id = a.class_session_id and s.archived_at is null)
      else exists (select 1 from public.schedules s where s.id = a.class_schedule_id and s.archived_at is null) end) end;
$$;

-- What a student or parent sees: the shared-note presentation, no audience, no other recipients.
create function edra_private.announcement_recipient_json(a public.announcements, p_kind text, p_key uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'state', a.state, 'title', a.title, 'body', a.body, 'publishedAt', a.published_at, 'editedAt', a.edited_at,
    'academy', (select jsonb_build_object('name', ac.name, 'slug', ac.slug, 'icon', ac.icon, 'bannerArtwork', ac.banner_artwork, 'bannerColor', ac.banner_color)
      from public.academies ac where ac.id = a.academy_id),
    'context', (select jsonb_strip_nulls(jsonb_build_object('level', gl.name, 'group', g.name))
      from public.annual_student_records r left join public.global_levels gl on gl.id = r.level_id
      left join public.groups g on g.id = r.primary_group_id where r.id = p_key and p_kind <> 'staff'),
    'author', jsonb_build_object('name', edra_private.announcement_person(a.author_id), 'avatarPath', (select p.avatar_path from public.profiles p where p.id = a.author_id)),
    'class', edra_private.announcement_class_json(a),
    'read', (select x.read_at is not null from public.announcement_recipients x where x.announcement_id = a.id and x.kind = p_kind and x.recipient_key = p_key)
  ) || edra_private.announcement_reactions_json(a.id, p_kind, p_key);
$$;

create function edra_private.announcement_item_json(a public.announcements, p_kind text, p_key uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', a.id, 'title', a.title, 'preview', left(regexp_replace(a.body, '\s+', ' ', 'g'), 160),
    'publishedAt', a.published_at, 'editedAt', a.edited_at, 'authorName', edra_private.announcement_person(a.author_id),
    'read', (select x.read_at is not null from public.announcement_recipients x where x.announcement_id = a.id and x.kind = p_kind and x.recipient_key = p_key),
    'class', edra_private.announcement_class_json(a));
$$;

create function edra_private.announcement_targets_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', t.kind,
    'id', coalesce(t.level_id, coalesce(t.group_id, t.session_id, t.schedule_id, t.assignment_id, t.exam_id, t.record_id)::text),
    'label', t.label) order by t.position), '[]'::jsonb)
  from public.announcement_targets t where t.announcement_id = p_id;
$$;

-- Who may see reactor identities: the author, management, or a staff recipient of a staff announcement.
create function edra_private.announcement_sees_reactors(a public.announcements, p_user uuid, p_role public.academy_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select a.author_id = p_user or edra_private.announcement_is_manager(p_role)
    or (a.mode = 'staff' and exists (select 1 from public.announcement_recipients r where r.announcement_id = a.id and r.kind = 'staff' and r.recipient_key = p_user));
$$;

-- The staff projection. Managers and the author manage it; staff recipients read published staff announcements.
create function edra_private.announcement_staff_json(a public.announcements, p_user uuid, p_role public.academy_role) returns jsonb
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
    'class', edra_private.announcement_class_json(a),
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

-- Whether a staff caller may see this announcement at all.
create function edra_private.announcement_staff_visible(a public.announcements, p_user uuid, p_role public.academy_role) returns boolean
language sql stable security definer set search_path = '' as $$
  select edra_private.announcement_is_manager(p_role) or a.author_id = p_user
    or (a.mode = 'staff' and a.state in ('published', 'withdrawn')
      and exists (select 1 from public.announcement_recipients r where r.announcement_id = a.id and r.kind = 'staff' and r.recipient_key = p_user));
$$;

-- Locks an announcement the caller manages (management or its author) at the expected version.
create function edra_private.announcement_lock_managed(p_academy_id uuid, p_id uuid, p_expected_version integer) returns public.announcements
language plpgsql security definer set search_path = '' as $$
declare a public.announcements; role public.academy_role := edra_private.announcement_caller(p_academy_id);
begin
  select * into a from public.announcements x where x.id = p_id and x.academy_id = p_academy_id for update;
  if not found or not edra_private.announcement_staff_visible(a, auth.uid(), role) then perform edra_private.announcement_fail('not_found'); end if;
  if not (edra_private.announcement_is_manager(role) or a.author_id = auth.uid()) then perform edra_private.announcement_fail('not_permitted'); end if;
  if p_expected_version is null or a.version <> p_expected_version then perform edra_private.announcement_fail('stale'); end if;
  return a;
end $$;

-- Validates and stores the composer input (title, body, mode, delivery, targets, class) on an unpublished row.
create function edra_private.announcement_store(p_id uuid, p_input jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.announcements;
  title text := btrim(coalesce(p_input->>'title', ''));
  body text := coalesce(p_input->>'body', '');
  mode text := p_input->>'mode';
  delivery text := nullif(p_input->>'delivery', '');
  targets jsonb := coalesce(p_input->'targets', '[]'::jsonb);
  klass jsonb := p_input->'class';
  t jsonb;
  pos integer := 0;
  label text;
  uid uuid;
  sc public.schedules;
  se public.sessions;
  slot_start time; slot_end time;
  occ date;
begin
  select * into a from public.announcements x where x.id = p_id;
  if char_length(title) not between 1 and 150 or char_length(body) not between 1 and 5000 or btrim(body) = ''
    or mode is null or mode not in ('students', 'staff')
    or (mode = 'students' and (delivery is null or delivery not in ('students', 'parents', 'both')))
    or jsonb_typeof(targets) <> 'array' or jsonb_array_length(targets) > 100
    or (klass is not null and jsonb_typeof(klass) not in ('object', 'null')) then
    perform edra_private.announcement_fail('validation');
  end if;
  if mode = 'staff' then delivery := null; end if;

  delete from public.announcement_targets x where x.announcement_id = p_id;
  for t in select value from jsonb_array_elements(targets) loop
    if jsonb_typeof(t) <> 'object' or (t->>'kind') is null then perform edra_private.announcement_fail('validation'); end if;
    if (mode = 'staff') <> ((t->>'kind') = 'staff') then perform edra_private.announcement_fail('validation'); end if;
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

  update public.announcements x set title = announcement_store.title, body = announcement_store.body, mode = announcement_store.mode,
    delivery = announcement_store.delivery, class_session_id = null, class_schedule_id = null, class_occurs_on = null, class_starts_at = null,
    class_title = null, class_starts = null, class_ends = null
  where x.id = p_id;

  if klass is not null and jsonb_typeof(klass) = 'object' then
    if (klass->>'sessionId') is not null then
      if (klass->>'sessionId') !~ '^[0-9a-fA-F-]{36}$' then perform edra_private.announcement_fail('validation'); end if;
      select * into se from public.sessions s where s.id = (klass->>'sessionId')::uuid and s.academy_id = a.academy_id
        and s.academic_year_id = a.academic_year_id and s.archived_at is null;
      if not found then perform edra_private.announcement_fail('class_unavailable'); end if;
      update public.announcements x set class_session_id = se.id,
        class_title = left(coalesce((select n.name from public.schedule_occurrence_names n where n.schedule_id = se.schedule_id
          and n.occurs_on = (se.started_at at time zone 'Africa/Cairo')::date), se.schedule_title), 200),
        class_starts = se.started_at, class_ends = coalesce(se.ended_at, se.auto_end_at)
      where x.id = p_id;
    else
      if (klass->>'scheduleId') !~ '^[0-9a-fA-F-]{36}$' or (klass->>'date') !~ '^\d{4}-\d{2}-\d{2}$' or (klass->>'startsAt') !~ '^([01]\d|2[0-3]):[0-5]\d$' then
        perform edra_private.announcement_fail('validation');
      end if;
      occ := (klass->>'date')::date;
      select * into sc from public.schedules s where s.id = (klass->>'scheduleId')::uuid and s.academy_id = a.academy_id
        and s.academic_year_id = a.academic_year_id and s.archived_at is null;
      if not found then perform edra_private.announcement_fail('class_unavailable'); end if;
      select o.starts_at, o.ends_at into slot_start, slot_end from (
        select sl.starts_at, sl.ends_at from public.schedule_slots sl
          where sc.kind = 'recurring' and sl.schedule_id = sc.id and sl.weekday = extract(isodow from occ) and occ between sc.starts_on and sc.ends_on
        union all
        select ss.starts_at, ss.ends_at from public.schedule_sessions ss where sc.kind = 'one_off' and ss.schedule_id = sc.id and ss.occurs_on = occ
      ) o where o.starts_at = (klass->>'startsAt')::time;
      if slot_start is null then perform edra_private.announcement_fail('class_unavailable'); end if;
      update public.announcements x set class_schedule_id = sc.id, class_occurs_on = occ, class_starts_at = slot_start,
        class_title = left(coalesce((select n.name from public.schedule_occurrence_names n where n.schedule_id = sc.id and n.occurs_on = occ), sc.title), 200),
        class_starts = (occ + slot_start) at time zone 'Africa/Cairo', class_ends = (occ + slot_end) at time zone 'Africa/Cairo'
      where x.id = p_id;
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Staff commands and reads

-- What the caller may do in the composer.
create function public.announcement_staff_context(p_academy_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare role public.academy_role := edra_private.announcement_caller(p_academy_id); open_year uuid := edra_private.announcement_open_year(p_academy_id);
begin
  return jsonb_build_object('role', role, 'yearId', open_year, 'manager', edra_private.announcement_is_manager(role),
    'canPublish', open_year is not null and (edra_private.announcement_is_manager(role) or exists (select 1 from public.announcement_scopes s
      where s.academy_id = p_academy_id and s.academic_year_id = open_year and s.user_id = auth.uid())),
    'scope', (select coalesce(jsonb_agg(jsonb_build_object('kind', case when s.level_id is not null then 'level' else 'group' end,
      'id', coalesce(s.level_id, s.group_id::text), 'label', coalesce(gl.name, g.name)) order by gl.sort_order nulls last, g.name), '[]'::jsonb)
      from public.announcement_scopes s left join public.global_levels gl on gl.id = s.level_id left join public.groups g on g.id = s.group_id
      where s.academy_id = p_academy_id and s.academic_year_id = open_year and s.user_id = auth.uid()));
end $$;

-- Audience picker search: up to 20 options of each kind, never parent phones. Instructors see only covered grades,
-- groups and students; sessions, classes and assessments are checked in full when previewed or published.
create function public.search_announcement_audience(p_academy_id uuid, p_query text, p_kind text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  role public.academy_role := edra_private.announcement_caller(p_academy_id);
  open_year uuid := edra_private.announcement_open_year(p_academy_id);
  q text := '%' || replace(replace(replace(btrim(coalesce(p_query, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  manager boolean := edra_private.announcement_is_manager(role);
  me uuid := auth.uid();
begin
  if char_length(coalesce(p_query, '')) > 100 or (p_kind is not null and p_kind not in ('level', 'group', 'session', 'class', 'assignment', 'exam', 'student')) then
    perform edra_private.announcement_fail('validation');
  end if;
  if open_year is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(o) from (
    (select jsonb_build_object('kind', 'level', 'id', l.level_id, 'label', gl.name,
        'detail', (select count(*) from public.annual_student_records r where r.academy_id = p_academy_id and r.academic_year_id = open_year
          and r.archived_at is null and r.level_id = l.level_id)::text || ' students') o
      from public.academy_levels l join public.global_levels gl on gl.id = l.level_id
      where l.academy_id = p_academy_id and (p_kind is null or p_kind = 'level') and gl.name ilike q
        and (manager or exists (select 1 from public.announcement_scopes s where s.academy_id = p_academy_id and s.academic_year_id = open_year
          and s.user_id = me and s.level_id = l.level_id))
      order by l.sort_order limit 20)
    union all
    (select jsonb_build_object('kind', 'group', 'id', g.id, 'label', g.name, 'detail', gl.name)
      from public.groups g join public.global_levels gl on gl.id = g.level_id
      where g.academy_id = p_academy_id and g.academic_year_id = open_year and g.archived_at is null and (p_kind is null or p_kind = 'group')
        and g.name ilike q
        and (manager or exists (select 1 from public.announcement_scopes s where s.academy_id = p_academy_id and s.academic_year_id = open_year
          and s.user_id = me and (s.group_id = g.id or s.level_id = g.level_id)))
      order by g.name, g.id limit 20)
    union all
    (select jsonb_build_object('kind', 'session', 'id', s.id, 'label', coalesce(n.name, s.schedule_title),
        'detail', to_char(s.started_at at time zone 'Africa/Cairo', 'DD Mon YYYY, HH24:MI'))
      from public.sessions s left join public.schedule_occurrence_names n on n.schedule_id = s.schedule_id
        and n.occurs_on = (s.started_at at time zone 'Africa/Cairo')::date
      where s.academy_id = p_academy_id and s.academic_year_id = open_year and s.archived_at is null and (p_kind is null or p_kind = 'session')
        and coalesce(n.name, s.schedule_title) ilike q and s.started_at > now() - interval '30 days'
      order by s.started_at desc, s.id limit 20)
    union all
    (select jsonb_build_object('kind', 'class', 'id', s.id, 'label', s.title, 'detail', coalesce(g.name, gl.name))
      from public.schedules s left join public.groups g on g.id = s.group_id left join public.global_levels gl on gl.id = s.level_id
      where s.academy_id = p_academy_id and s.academic_year_id = open_year and s.archived_at is null and (p_kind is null or p_kind = 'class')
        and s.title ilike q
      order by s.title, s.id limit 20)
    union all
    (select jsonb_build_object('kind', 'assignment', 'id', x.id, 'label', x.title, 'detail', 'Assignment')
      from public.assignments x where x.academy_id = p_academy_id and x.academic_year_id = open_year and x.state <> 'archived'
        and (p_kind is null or p_kind = 'assignment') and x.title ilike q
      order by x.created_at desc, x.id limit 20)
    union all
    (select jsonb_build_object('kind', 'exam', 'id', x.id, 'label', x.title, 'detail', 'Exam')
      from public.exams x where x.academy_id = p_academy_id and x.academic_year_id = open_year and x.archived_at is null and x.audience is not null
        and (p_kind is null or p_kind = 'exam') and x.title ilike q
      order by x.created_at desc, x.id limit 20)
    union all
    (select jsonb_build_object('kind', 'student', 'id', r.id, 'label', r.full_name, 'detail', concat_ws(' · ', gl.name, g.name))
      from public.annual_student_records r join public.global_levels gl on gl.id = r.level_id left join public.groups g on g.id = r.primary_group_id
      where r.academy_id = p_academy_id and r.academic_year_id = open_year and r.archived_at is null and (p_kind is null or p_kind = 'student')
        and r.full_name ilike q and (manager or edra_private.announcement_scope_covers(me, r))
      order by r.full_name, r.id limit 20)
  ) options(o)), '[]'::jsonb);
end $$;

-- Recipient counts the input would reach now, after the same authority checks as publication.
create function public.preview_announcement_audience(p_academy_id uuid, p_input jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  role public.academy_role := edra_private.announcement_caller(p_academy_id);
  open_year uuid := edra_private.announcement_open_year(p_academy_id);
  a public.announcements;
  counts jsonb;
begin
  if open_year is null then perform edra_private.announcement_fail('year_closed'); end if;
  -- A throwaway row in a subtransaction: the same validation and resolution as publication, then rolled back.
  begin
    insert into public.announcements (id, academy_id, academic_year_id, author_id, mode, delivery, title, body)
    values (gen_random_uuid(), p_academy_id, open_year, auth.uid(), case when p_input->>'mode' = 'staff' then 'staff' else 'students' end,
      case when p_input->>'mode' = 'staff' then null else 'both' end, 'Preview', 'Preview')
    returning * into a;
    perform edra_private.announcement_store(a.id, p_input || jsonb_build_object('title', 'Preview', 'body', 'Preview', 'class', null,
      'delivery', coalesce(nullif(p_input->>'delivery', ''), 'both')));
    select * into a from public.announcements x where x.id = a.id;
    perform edra_private.announcement_check(a, auth.uid());
    counts := edra_private.announcement_counts(a);
    raise exception using errcode = 'EDRAP', message = counts::text;
  exception when sqlstate 'EDRAP' then counts := sqlerrm::jsonb;
  end;
  return counts;
end $$;

-- Creates (client-generated id; a retry by the author returns the stored row) or updates an unpublished announcement,
-- then applies the action: draft (keeps it unscheduled), schedule (validated now, rechecked when due) or publish.
create function public.save_announcement(p_academy_id uuid, p_id uuid, p_expected_version integer, p_input jsonb, p_action text,
  p_scheduled_for timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  role public.academy_role := edra_private.announcement_caller(p_academy_id);
  open_year uuid := edra_private.announcement_open_year(p_academy_id);
  a public.announcements;
  stamp timestamptz := clock_timestamp();
begin
  if p_id is null or p_action is null or p_action not in ('draft', 'schedule', 'publish') or p_input is null or jsonb_typeof(p_input) <> 'object'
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

  perform edra_private.announcement_store(p_id, p_input);
  update public.announcements set state = 'draft', scheduled_for = null, scheduled_by = null, failure = null, failed_at = null,
    version = case when p_expected_version is null then 1 else version + 1 end, updated_at = stamp
  where id = p_id;
  select * into a from public.announcements x where x.id = p_id;

  if p_action = 'schedule' then
    perform edra_private.announcement_check(a, auth.uid());
    if not exists (select 1 from edra_private.announcement_audience(a)) then perform edra_private.announcement_fail('no_recipients'); end if;
    update public.announcements set state = 'scheduled', scheduled_for = p_scheduled_for, scheduled_by = auth.uid() where id = p_id
    returning * into a;
  elsif p_action = 'publish' then
    a := edra_private.announcement_publish(p_id, auth.uid());
  end if;
  return edra_private.announcement_staff_json(a, auth.uid(), role);
end $$;

-- Returns a scheduled or failed announcement to draft; it will not publish.
create function public.cancel_announcement_schedule(p_academy_id uuid, p_id uuid, p_expected_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.announcements := edra_private.announcement_lock_managed(p_academy_id, p_id, p_expected_version);
begin
  if a.state not in ('scheduled', 'failed') then perform edra_private.announcement_fail('invalid_state'); end if;
  update public.announcements set state = 'draft', scheduled_for = null, scheduled_by = null, failure = null, failed_at = null,
    version = version + 1, updated_at = clock_timestamp()
  where id = p_id returning * into a;
  return edra_private.announcement_staff_json(a, auth.uid(), edra_private.announcement_role(p_academy_id, auth.uid()));
end $$;

-- Deletes an announcement that was never published.
create function public.delete_announcement(p_academy_id uuid, p_id uuid, p_expected_version integer) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.announcements := edra_private.announcement_lock_managed(p_academy_id, p_id, p_expected_version);
begin
  if a.state not in ('draft', 'scheduled', 'failed') then perform edra_private.announcement_fail('invalid_state'); end if;
  delete from public.announcement_targets where announcement_id = p_id;
  delete from public.announcements where id = p_id;
end $$;

-- Corrects a published announcement's title and body; the audience stays fixed and nobody is notified again.
create function public.correct_announcement(p_academy_id uuid, p_id uuid, p_expected_version integer, p_title text, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.announcements := edra_private.announcement_lock_managed(p_academy_id, p_id, p_expected_version); title text := btrim(coalesce(p_title, ''));
begin
  if a.state <> 'published' then perform edra_private.announcement_fail('invalid_state'); end if;
  if char_length(title) not between 1 and 150 or char_length(coalesce(p_body, '')) not between 1 and 5000 or btrim(p_body) = '' then
    perform edra_private.announcement_fail('validation');
  end if;
  if a.title = title and a.body = p_body then return edra_private.announcement_staff_json(a, auth.uid(), edra_private.announcement_role(p_academy_id, auth.uid())); end if;
  insert into public.announcement_revisions (announcement_id, academy_id, revision, title, body, replaced_by)
  values (a.id, a.academy_id, a.revision, a.title, a.body, auth.uid());
  update public.announcements x set title = correct_announcement.title, body = p_body, revision = x.revision + 1, edited_at = clock_timestamp(),
    edited_by = auth.uid(), version = x.version + 1, updated_at = clock_timestamp()
  where x.id = p_id returning * into a;
  return edra_private.announcement_staff_json(a, auth.uid(), edra_private.announcement_role(p_academy_id, auth.uid()));
end $$;

-- Withdraws a published announcement: recipients lose it, reactions stop, history stays for staff.
create function public.withdraw_announcement(p_academy_id uuid, p_id uuid, p_expected_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.announcements := edra_private.announcement_lock_managed(p_academy_id, p_id, p_expected_version);
begin
  if a.state <> 'published' then perform edra_private.announcement_fail('invalid_state'); end if;
  update public.announcements set state = 'withdrawn', withdrawn_at = clock_timestamp(), withdrawn_by = auth.uid(), version = version + 1,
    updated_at = clock_timestamp()
  where id = p_id returning * into a;
  return edra_private.announcement_staff_json(a, auth.uid(), edra_private.announcement_role(p_academy_id, auth.uid()));
end $$;

-- Staff lists, 25 per page by keyset. box: sent (published and withdrawn), drafts (draft, scheduled, failed) or
-- received (published staff announcements addressed to the caller). Management sees the academy; others their own.
create function public.list_announcements(p_academy_id uuid, p_box text, p_status text, p_before timestamptz, p_before_id uuid, p_limit integer)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  role public.academy_role := edra_private.announcement_caller(p_academy_id);
  manager boolean := edra_private.announcement_is_manager(role);
  me uuid := auth.uid();
  size integer := least(greatest(coalesce(p_limit, 25), 1), 50);
begin
  if p_box is null or p_box not in ('sent', 'drafts', 'received') or (p_before is null) <> (p_before_id is null)
    or (p_status is not null and p_status not in ('published', 'withdrawn', 'draft', 'scheduled', 'failed')) then
    perform edra_private.announcement_fail('validation');
  end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(item order by sort_at desc, id desc) from (
    select x.id, coalesce(case when p_box = 'drafts' then x.updated_at else x.published_at end, x.updated_at) as sort_at,
      jsonb_build_object('id', x.id, 'state', x.state, 'mode', x.mode, 'delivery', x.delivery, 'title', x.title,
        'authorName', edra_private.announcement_person(x.author_id), 'mine', x.author_id = me,
        'publishedAt', x.published_at, 'scheduledFor', x.scheduled_for, 'updatedAt', x.updated_at, 'failure', x.failure,
        'editedAt', x.edited_at,
        'audience', (select string_agg(t.label, ', ' order by t.position) from public.announcement_targets t where t.announcement_id = x.id),
        'recipients', case when x.state in ('published', 'withdrawn') then x.student_count + x.parent_count + x.staff_count end,
        'unread', case when p_box = 'received' then (select r.read_at is null from public.announcement_recipients r
          where r.announcement_id = x.id and r.kind = 'staff' and r.recipient_key = me) end,
        'sortAt', coalesce(case when p_box = 'drafts' then x.updated_at else x.published_at end, x.updated_at)) as item
    from public.announcements x
    where x.academy_id = p_academy_id
      and case p_box
        when 'sent' then x.state in ('published', 'withdrawn') and (manager or x.author_id = me)
        when 'drafts' then x.state in ('draft', 'scheduled', 'failed') and (manager or x.author_id = me)
        else x.state = 'published' and x.mode = 'staff' and exists (select 1 from public.announcement_recipients r
          where r.announcement_id = x.id and r.kind = 'staff' and r.recipient_key = me)
      end
      and (p_status is null or x.state = p_status)
      and (p_before is null or (coalesce(case when p_box = 'drafts' then x.updated_at else x.published_at end, x.updated_at), x.id) < (p_before, p_before_id))
    order by sort_at desc, x.id desc
    limit size
  ) page), '[]'::jsonb));
end $$;

create function public.get_announcement(p_academy_id uuid, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare role public.academy_role := edra_private.announcement_caller(p_academy_id); a public.announcements;
begin
  select * into a from public.announcements x where x.id = p_id and x.academy_id = p_academy_id;
  if not found or not edra_private.announcement_staff_visible(a, auth.uid(), role) then perform edra_private.announcement_fail('not_found'); end if;
  -- A staff recipient who does not manage it loses access once it is withdrawn.
  if a.state = 'withdrawn' and not (edra_private.announcement_is_manager(role) or a.author_id = auth.uid()) then
    perform edra_private.announcement_fail('withdrawn');
  end if;
  return edra_private.announcement_staff_json(a, auth.uid(), role);
end $$;

-- Reaction identities for the author, management and recipients of a staff announcement only.
create function public.list_announcement_reactors(p_academy_id uuid, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare role public.academy_role := edra_private.announcement_caller(p_academy_id); a public.announcements;
begin
  select * into a from public.announcements x where x.id = p_id and x.academy_id = p_academy_id;
  if not found or not edra_private.announcement_staff_visible(a, auth.uid(), role) then perform edra_private.announcement_fail('not_found'); end if;
  if not edra_private.announcement_sees_reactors(a, auth.uid(), role) then perform edra_private.announcement_fail('not_permitted'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('kind', x.kind, 'emoji', x.emoji, 'reactedAt', x.reacted_at,
      'name', case x.kind when 'staff' then edra_private.announcement_person(x.recipient_key)
        else (select r.full_name from public.annual_student_records r where r.id = x.recipient_key) end)
      order by x.emoji, x.reacted_at, x.kind, x.recipient_key)
    from public.announcement_reactions x where x.announcement_id = a.id), '[]'::jsonb);
end $$;

-- Staff recipients: read receipts and reactions on published staff announcements.
create function edra_private.announcement_staff_recipient(p_academy_id uuid, p_id uuid) returns public.announcements
language plpgsql security definer set search_path = '' as $$
declare a public.announcements;
begin
  perform edra_private.announcement_caller(p_academy_id);
  select x.* into a from public.announcements x join public.announcement_recipients r on r.announcement_id = x.id
    and r.kind = 'staff' and r.recipient_key = auth.uid()
  where x.id = p_id and x.academy_id = p_academy_id and x.mode = 'staff';
  if not found then perform edra_private.announcement_fail('not_found'); end if;
  if a.state <> 'published' then perform edra_private.announcement_fail('withdrawn'); end if;
  return a;
end $$;

create function public.mark_announcement_read(p_academy_id uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.announcements := edra_private.announcement_staff_recipient(p_academy_id, p_id);
begin
  update public.announcement_recipients set read_at = clock_timestamp()
  where announcement_id = a.id and kind = 'staff' and recipient_key = auth.uid() and read_at is null;
end $$;

create function edra_private.announcement_react(p_id uuid, p_kind text, p_key uuid, p_emoji text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_emoji is not null and (char_length(p_emoji) not between 1 and 16 or p_emoji ~ '[[:space:][:cntrl:]]') then
    perform edra_private.announcement_fail('validation');
  end if;
  -- Serializes one recipient's changes; different recipients never block each other.
  perform 1 from public.announcement_recipients r where r.announcement_id = p_id and r.kind = p_kind and r.recipient_key = p_key for update;
  if p_emoji is null then
    delete from public.announcement_reactions where announcement_id = p_id and kind = p_kind and recipient_key = p_key;
  else
    insert into public.announcement_reactions (announcement_id, academy_id, kind, recipient_key, emoji)
    select p_id, a.academy_id, p_kind, p_key, p_emoji from public.announcements a where a.id = p_id
    on conflict (announcement_id, kind, recipient_key) do update set emoji = excluded.emoji, reacted_at = clock_timestamp()
      where public.announcement_reactions.emoji is distinct from excluded.emoji;
  end if;
  return edra_private.announcement_reactions_json(p_id, p_kind, p_key);
end $$;

create function public.set_announcement_reaction(p_academy_id uuid, p_id uuid, p_emoji text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.announcements := edra_private.announcement_staff_recipient(p_academy_id, p_id);
begin
  return edra_private.announcement_react(a.id, 'staff', auth.uid(), p_emoji);
end $$;

create function public.announcement_unread(p_academy_id uuid) returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  perform edra_private.announcement_caller(p_academy_id);
  return (select count(*) from public.announcement_recipients r join public.announcements a on a.id = r.announcement_id
    where r.kind = 'staff' and r.recipient_key = auth.uid() and r.read_at is null and a.academy_id = p_academy_id and a.state = 'published');
end $$;

-- Instructor publishing scope: management reads and replaces one instructor's grades and groups for the open year.
create function public.get_announcement_scope(p_academy_id uuid, p_user_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare role public.academy_role := edra_private.announcement_caller(p_academy_id); open_year uuid := edra_private.announcement_open_year(p_academy_id);
begin
  if not edra_private.announcement_is_manager(role) then perform edra_private.announcement_fail('not_permitted'); end if;
  if not exists (select 1 from public.academy_memberships m where m.academy_id = p_academy_id and m.user_id = p_user_id and m.role = 'instructor') then
    perform edra_private.announcement_fail('not_found');
  end if;
  return jsonb_build_object('yearId', open_year,
    'items', coalesce((select jsonb_agg(jsonb_build_object('kind', case when s.level_id is not null then 'level' else 'group' end,
      'id', coalesce(s.level_id, s.group_id::text), 'label', coalesce(gl.name, g.name)) order by s.level_id nulls last, g.name)
      from public.announcement_scopes s left join public.global_levels gl on gl.id = s.level_id left join public.groups g on g.id = s.group_id
      where s.academy_id = p_academy_id and s.academic_year_id = open_year and s.user_id = p_user_id), '[]'::jsonb),
    'levels', coalesce((select jsonb_agg(jsonb_build_object('id', l.level_id, 'label', gl.name) order by l.sort_order)
      from public.academy_levels l join public.global_levels gl on gl.id = l.level_id where l.academy_id = p_academy_id), '[]'::jsonb),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'label', g.name, 'levelId', g.level_id) order by g.name, g.id)
      from public.groups g where g.academy_id = p_academy_id and g.academic_year_id = open_year and g.archived_at is null), '[]'::jsonb));
end $$;

create function public.set_announcement_scope(p_academy_id uuid, p_user_id uuid, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare role public.academy_role := edra_private.announcement_caller(p_academy_id); open_year uuid := edra_private.announcement_open_year(p_academy_id);
begin
  if not edra_private.announcement_is_manager(role) then perform edra_private.announcement_fail('not_permitted'); end if;
  if open_year is null then perform edra_private.announcement_fail('year_closed'); end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 200
    or exists (select 1 from jsonb_array_elements(p_items) x where jsonb_typeof(x) <> 'object' or (x->>'kind') is null
      or (x->>'kind') not in ('level', 'group') or (x->>'id') is null
      or ((x->>'kind') = 'group' and (x->>'id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')) then
    perform edra_private.announcement_fail('validation');
  end if;
  perform 1 from public.academy_memberships m where m.academy_id = p_academy_id and m.user_id = p_user_id and m.role = 'instructor' for share;
  if not found then perform edra_private.announcement_fail('not_found'); end if;
  if exists (select 1 from jsonb_array_elements(p_items) x where (x->>'kind' = 'level' and not exists (select 1 from public.academy_levels l
        where l.academy_id = p_academy_id and l.level_id = x->>'id'))
      or (x->>'kind' = 'group' and not exists (select 1 from public.groups g where g.id = (x->>'id')::uuid and g.academy_id = p_academy_id
        and g.academic_year_id = open_year and g.archived_at is null))) then
    perform edra_private.announcement_fail('target_unavailable');
  end if;
  delete from public.announcement_scopes where academy_id = p_academy_id and academic_year_id = open_year and user_id = p_user_id;
  insert into public.announcement_scopes (academy_id, academic_year_id, user_id, level_id, group_id, created_by)
  select distinct p_academy_id, open_year, p_user_id, case when x->>'kind' = 'level' then x->>'id' end,
    case when x->>'kind' = 'group' then (x->>'id')::uuid end, auth.uid()
  from jsonb_array_elements(p_items) x
  on conflict do nothing;
  return public.get_announcement_scope(p_academy_id, p_user_id);
end $$;

-- The linked class and matching audience for a composer opened from a session or a schedule occurrence. Returns null
-- when the class is not in this academy's open year; the composer then opens without it.
create function public.announcement_class_prefill(p_academy_id uuid, p_session_id uuid, p_schedule_id uuid, p_date date, p_time text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  role public.academy_role := edra_private.announcement_caller(p_academy_id);
  open_year uuid := edra_private.announcement_open_year(p_academy_id);
  se public.sessions;
  sc public.schedules;
  slot_start time; slot_end time;
  title text;
begin
  if p_session_id is not null then
    select * into se from public.sessions s where s.id = p_session_id and s.academy_id = p_academy_id and s.academic_year_id = open_year and s.archived_at is null;
    if not found then return null; end if;
    title := coalesce((select n.name from public.schedule_occurrence_names n where n.schedule_id = se.schedule_id
      and n.occurs_on = (se.started_at at time zone 'Africa/Cairo')::date), se.schedule_title);
    return jsonb_build_object(
      'target', jsonb_build_object('kind', 'session', 'id', se.id, 'label', title || ' · ' || to_char(se.started_at at time zone 'Africa/Cairo', 'DD Mon YYYY')),
      'class', jsonb_build_object('sessionId', se.id),
      'linked', jsonb_build_object('title', title, 'startsAt', se.started_at, 'endsAt', coalesce(se.ended_at, se.auto_end_at), 'sessionId', se.id,
        'scheduleId', null, 'occursOn', null, 'available', true));
  end if;
  if p_schedule_id is null or p_date is null or p_time is null or p_time !~ '^([01]\d|2[0-3]):[0-5]\d$' then return null; end if;
  select * into sc from public.schedules s where s.id = p_schedule_id and s.academy_id = p_academy_id and s.academic_year_id = open_year and s.archived_at is null;
  if not found then return null; end if;
  select o.starts_at, o.ends_at into slot_start, slot_end from (
    select sl.starts_at, sl.ends_at from public.schedule_slots sl
      where sc.kind = 'recurring' and sl.schedule_id = sc.id and sl.weekday = extract(isodow from p_date) and p_date between sc.starts_on and sc.ends_on
    union all
    select ss.starts_at, ss.ends_at from public.schedule_sessions ss where sc.kind = 'one_off' and ss.schedule_id = sc.id and ss.occurs_on = p_date
  ) o where o.starts_at = p_time::time;
  if slot_start is null then return null; end if;
  title := coalesce((select n.name from public.schedule_occurrence_names n where n.schedule_id = sc.id and n.occurs_on = p_date), sc.title);
  return jsonb_build_object(
    'target', jsonb_build_object('kind', 'class', 'id', sc.id, 'label', sc.title),
    'class', jsonb_build_object('scheduleId', sc.id, 'date', p_date, 'startsAt', to_char(slot_start, 'HH24:MI')),
    'linked', jsonb_build_object('title', title, 'startsAt', (p_date + slot_start) at time zone 'Africa/Cairo',
      'endsAt', (p_date + slot_end) at time zone 'Africa/Cairo', 'sessionId', null, 'scheduleId', sc.id, 'occursOn', p_date, 'available', true));
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Students: their own current open-year record, never another student's announcements.

create function edra_private.my_announcement_record(p_academy_id uuid) returns public.annual_student_records
language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records;
begin
  r := edra_private.my_current_record(p_academy_id);
  if r.id is null or r.archived_at is not null then perform edra_private.announcement_fail('student_unavailable'); end if;
  return r;
end $$;

create function public.list_my_announcements(p_academy_id uuid, p_before timestamptz, p_before_id uuid, p_limit integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records := edra_private.my_announcement_record(p_academy_id); size integer := least(greatest(coalesce(p_limit, 20), 1), 50);
begin
  if (p_before is null) <> (p_before_id is null) then perform edra_private.announcement_fail('validation'); end if;
  return jsonb_build_object(
    'unread', (select count(*) from public.announcement_recipients x join public.announcements a on a.id = x.announcement_id
      where x.kind = 'student' and x.recipient_key = r.id and x.read_at is null and a.state = 'published'),
    'items', coalesce((select jsonb_agg(edra_private.announcement_item_json(a, 'student', r.id) order by a.published_at desc, a.id desc)
      from (select a.id from public.announcement_recipients x join public.announcements a on a.id = x.announcement_id
        where x.kind = 'student' and x.recipient_key = r.id and a.state = 'published' and a.academy_id = p_academy_id
          and (p_before is null or (a.published_at, a.id) < (p_before, p_before_id))
        order by a.published_at desc, a.id desc limit size) page join public.announcements a on a.id = page.id), '[]'::jsonb));
end $$;

-- Opening marks it read. A withdrawn or unknown announcement returns its state only.
create function public.open_my_announcement(p_academy_id uuid, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.annual_student_records := edra_private.my_announcement_record(p_academy_id); a public.announcements;
begin
  select a2.* into a from public.announcements a2 join public.announcement_recipients x on x.announcement_id = a2.id
    and x.kind = 'student' and x.recipient_key = r.id
  where a2.id = p_id and a2.academy_id = p_academy_id;
  if not found then return jsonb_build_object('state', 'unavailable'); end if;
  if a.state <> 'published' then return jsonb_build_object('state', 'withdrawn'); end if;
  update public.announcement_recipients set read_at = clock_timestamp()
  where announcement_id = a.id and kind = 'student' and recipient_key = r.id and read_at is null;
  return edra_private.announcement_recipient_json(a, 'student', r.id);
end $$;

create function public.set_my_announcement_reaction(p_academy_id uuid, p_id uuid, p_emoji text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.annual_student_records := edra_private.my_announcement_record(p_academy_id); a public.announcements;
begin
  select a2.* into a from public.announcements a2 join public.announcement_recipients x on x.announcement_id = a2.id
    and x.kind = 'student' and x.recipient_key = r.id
  where a2.id = p_id and a2.academy_id = p_academy_id;
  if not found then perform edra_private.announcement_fail('not_found'); end if;
  if a.state <> 'published' then perform edra_private.announcement_fail('withdrawn'); end if;
  return edra_private.announcement_react(a.id, 'student', r.id, p_emoji);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Parents: the private report link resolves the record on every request (replaced/revoked links, archival and year
-- closure all close it). Staff preview reads the same projection without marking read or reacting.

create function public.list_parent_announcements(p_token text, p_before timestamptz, p_before_id uuid, p_limit integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records := edra_private.parent_report_record(p_token); size integer := least(greatest(coalesce(p_limit, 10), 1), 20);
begin
  if r.id is null then return null; end if;
  if (p_before is null) <> (p_before_id is null) then perform edra_private.announcement_fail('validation'); end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(edra_private.announcement_item_json(a, 'parent', r.id) order by a.published_at desc, a.id desc)
    from (select a.id from public.announcement_recipients x join public.announcements a on a.id = x.announcement_id
    where x.kind = 'parent' and x.recipient_key = r.id and a.state = 'published'
      and (p_before is null or (a.published_at, a.id) < (p_before, p_before_id))
    order by a.published_at desc, a.id desc limit size) page join public.announcements a on a.id = page.id), '[]'::jsonb));
end $$;

create function public.open_parent_announcement(p_token text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.annual_student_records := edra_private.parent_report_record(p_token); a public.announcements;
begin
  if r.id is null then return null; end if;
  select a2.* into a from public.announcements a2 join public.announcement_recipients x on x.announcement_id = a2.id
    and x.kind = 'parent' and x.recipient_key = r.id where a2.id = p_id;
  if not found then return jsonb_build_object('state', 'unavailable'); end if;
  if a.state <> 'published' then return jsonb_build_object('state', 'withdrawn'); end if;
  update public.announcement_recipients set read_at = clock_timestamp()
  where announcement_id = a.id and kind = 'parent' and recipient_key = r.id and read_at is null;
  return edra_private.announcement_recipient_json(a, 'parent', r.id);
end $$;

create function public.set_parent_announcement_reaction(p_token text, p_id uuid, p_emoji text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.annual_student_records := edra_private.parent_report_record(p_token); a public.announcements;
begin
  if r.id is null then return null; end if;
  select a2.* into a from public.announcements a2 join public.announcement_recipients x on x.announcement_id = a2.id
    and x.kind = 'parent' and x.recipient_key = r.id where a2.id = p_id;
  if not found then perform edra_private.announcement_fail('not_found'); end if;
  if a.state <> 'published' then perform edra_private.announcement_fail('withdrawn'); end if;
  return edra_private.announcement_react(a.id, 'parent', r.id, p_emoji);
end $$;

create function public.list_staff_parent_announcements(p_academy_id uuid, p_record_id uuid, p_before timestamptz, p_before_id uuid, p_limit integer)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records; size integer := least(greatest(coalesce(p_limit, 10), 1), 20);
begin
  perform edra_private.announcement_caller(p_academy_id);
  select * into r from public.annual_student_records x where x.id = p_record_id and x.academy_id = p_academy_id;
  if not found then perform edra_private.announcement_fail('not_found'); end if;
  if (p_before is null) <> (p_before_id is null) then perform edra_private.announcement_fail('validation'); end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(edra_private.announcement_item_json(a, 'parent', r.id) order by a.published_at desc, a.id desc)
    from (select a.id from public.announcement_recipients x join public.announcements a on a.id = x.announcement_id
    where x.kind = 'parent' and x.recipient_key = r.id and a.state = 'published'
      and (p_before is null or (a.published_at, a.id) < (p_before, p_before_id))
    order by a.published_at desc, a.id desc limit size) page join public.announcements a on a.id = page.id), '[]'::jsonb));
end $$;

create function public.get_staff_parent_announcement(p_academy_id uuid, p_record_id uuid, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.announcements;
begin
  perform edra_private.announcement_caller(p_academy_id);
  select a2.* into a from public.announcements a2 join public.announcement_recipients x on x.announcement_id = a2.id
    and x.kind = 'parent' and x.recipient_key = p_record_id where a2.id = p_id and a2.academy_id = p_academy_id;
  if not found then return jsonb_build_object('state', 'unavailable'); end if;
  if a.state <> 'published' then return jsonb_build_object('state', 'withdrawn'); end if;
  return edra_private.announcement_recipient_json(a, 'parent', p_record_id);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- Scheduled publication (Worker cron, service role). Each due announcement is claimed with skip locked, rechecked
-- against current authority and audience as the account that scheduled it, and published atomically; a failure
-- records its reason instead. A concurrent worker skips locked rows and an already published row is never reprocessed.

create function public.run_due_announcements(p_limit integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  due record;
  published integer := 0;
  failed integer := 0;
  reason text;
begin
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

-- ---------------------------------------------------------------------------------------------------------------
-- Grants

revoke all on function edra_private.guard_announcement_history(), edra_private.guard_announcement_targets(),
  edra_private.guard_announcement_recipients(), edra_private.guard_announcement_reactions(), edra_private.guard_announcement_revisions(),
  edra_private.announcement_fail(text), edra_private.announcement_role(uuid, uuid), edra_private.announcement_is_manager(public.academy_role),
  edra_private.announcement_caller(uuid), edra_private.announcement_open_year(uuid), edra_private.announcement_person(uuid),
  edra_private.announcement_scope_covers(uuid, public.annual_student_records), edra_private.announcement_target_records(public.announcement_targets),
  edra_private.announcement_check(public.announcements, uuid), edra_private.announcement_audience(public.announcements),
  edra_private.announcement_counts(public.announcements), edra_private.announcement_publish(uuid, uuid),
  edra_private.announcement_reactions_json(uuid, text, uuid), edra_private.announcement_class_json(public.announcements),
  edra_private.announcement_recipient_json(public.announcements, text, uuid), edra_private.announcement_item_json(public.announcements, text, uuid),
  edra_private.announcement_targets_json(uuid), edra_private.announcement_sees_reactors(public.announcements, uuid, public.academy_role),
  edra_private.announcement_staff_json(public.announcements, uuid, public.academy_role),
  edra_private.announcement_staff_visible(public.announcements, uuid, public.academy_role),
  edra_private.announcement_lock_managed(uuid, uuid, integer), edra_private.announcement_store(uuid, jsonb),
  edra_private.announcement_staff_recipient(uuid, uuid), edra_private.announcement_react(uuid, text, uuid, text),
  edra_private.my_announcement_record(uuid)
  from public, anon, authenticated;

revoke all on function public.announcement_staff_context(uuid), public.search_announcement_audience(uuid, text, text),
  public.preview_announcement_audience(uuid, jsonb), public.save_announcement(uuid, uuid, integer, jsonb, text, timestamptz),
  public.cancel_announcement_schedule(uuid, uuid, integer), public.delete_announcement(uuid, uuid, integer),
  public.correct_announcement(uuid, uuid, integer, text, text), public.withdraw_announcement(uuid, uuid, integer),
  public.list_announcements(uuid, text, text, timestamptz, uuid, integer), public.get_announcement(uuid, uuid),
  public.list_announcement_reactors(uuid, uuid), public.mark_announcement_read(uuid, uuid), public.set_announcement_reaction(uuid, uuid, text),
  public.announcement_unread(uuid), public.get_announcement_scope(uuid, uuid), public.set_announcement_scope(uuid, uuid, jsonb),
  public.announcement_class_prefill(uuid, uuid, uuid, date, text),
  public.list_my_announcements(uuid, timestamptz, uuid, integer), public.open_my_announcement(uuid, uuid),
  public.set_my_announcement_reaction(uuid, uuid, text),
  public.list_parent_announcements(text, timestamptz, uuid, integer), public.open_parent_announcement(text, uuid),
  public.set_parent_announcement_reaction(text, uuid, text),
  public.list_staff_parent_announcements(uuid, uuid, timestamptz, uuid, integer), public.get_staff_parent_announcement(uuid, uuid, uuid),
  public.run_due_announcements(integer)
  from public, anon, authenticated;

grant execute on function public.announcement_staff_context(uuid), public.search_announcement_audience(uuid, text, text),
  public.preview_announcement_audience(uuid, jsonb), public.save_announcement(uuid, uuid, integer, jsonb, text, timestamptz),
  public.cancel_announcement_schedule(uuid, uuid, integer), public.delete_announcement(uuid, uuid, integer),
  public.correct_announcement(uuid, uuid, integer, text, text), public.withdraw_announcement(uuid, uuid, integer),
  public.list_announcements(uuid, text, text, timestamptz, uuid, integer), public.get_announcement(uuid, uuid),
  public.list_announcement_reactors(uuid, uuid), public.mark_announcement_read(uuid, uuid), public.set_announcement_reaction(uuid, uuid, text),
  public.announcement_unread(uuid), public.get_announcement_scope(uuid, uuid), public.set_announcement_scope(uuid, uuid, jsonb),
  public.announcement_class_prefill(uuid, uuid, uuid, date, text),
  public.list_my_announcements(uuid, timestamptz, uuid, integer), public.open_my_announcement(uuid, uuid),
  public.set_my_announcement_reaction(uuid, uuid, text),
  public.list_staff_parent_announcements(uuid, uuid, timestamptz, uuid, integer), public.get_staff_parent_announcement(uuid, uuid, uuid)
  to authenticated;
grant execute on function public.list_parent_announcements(text, timestamptz, uuid, integer), public.open_parent_announcement(text, uuid),
  public.set_parent_announcement_reaction(text, uuid, text) to anon, authenticated;
grant execute on function public.run_due_announcements(integer) to service_role;

commit;
