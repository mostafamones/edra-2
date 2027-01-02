-- Non-destructive performance optimizations:
-- 1. Missing hot-table B-tree / partial / expression / pg_trgm GIN indexes.
-- 2. Prune student_notification_deliveries in edra_private.prune_notification_state() to prevent unbounded growth.
-- 3. Move inline api_rate_windows / attendance_requests DELETE sweeps out of edra_private.record_quota_hit() into pg_cron.
-- 4. Eliminate per-row JWT JSONB re-parsing in edra_auth.session_allowed() via exact raw-claims GUC guard.
-- 5. Add 0-arg InitPlan-cacheable public.my_active_academy_ids() helper and rewrite hot multi-row SELECT RLS policies.

create extension if not exists pg_trgm with schema extensions;

-- 1. Hot-table B-tree, partial, and expression indexes -------------------------------------------
create index if not exists academy_memberships_user_active_idx
  on public.academy_memberships (user_id, academy_id)
  where suspended_at is null;

create index if not exists content_assets_academy_lesson_idx
  on public.content_assets (academy_id, lesson_id);

create index if not exists attendance_sheets_unpublished_idx
  on public.attendance_sheets (academy_id, academic_year_id)
  where revision > coalesce(published_revision, 0);

create index if not exists assignment_online_submissions_record_idx
  on public.assignment_online_submissions (record_id);

create index if not exists announcements_withdrawn_purge_idx
  on public.announcements (withdrawn_at, id)
  where state = 'withdrawn';

create index if not exists exams_effective_close_idx
  on public.exams ((least(actual_closes_at, offering_closed_at)))
  where least(actual_closes_at, offering_closed_at) is not null;

create index if not exists content_lessons_academy_updated_idx
  on public.content_lessons (academy_id, updated_at desc, id);

create index if not exists content_lessons_academy_published_updated_idx
  on public.content_lessons (academy_id, updated_at desc, id)
  where state = 'published';

create index if not exists concern_focus_seen_at_idx
  on edra_private.concern_focus (seen_at);

create index if not exists student_notification_deliveries_prune_idx
  on public.student_notification_deliveries (updated_at)
  where status in ('sent', 'skipped', 'failed');

-- Trigram GIN indexes strictly on high-cardinality ILIKE '%...%' tables (avoiding write amplification on small academy-scoped metadata tables)
create index if not exists annual_student_records_full_name_trgm_idx
  on public.annual_student_records using gin (full_name extensions.gin_trgm_ops);

create index if not exists concern_messages_body_trgm_idx
  on public.concern_messages using gin (body extensions.gin_trgm_ops);

create index if not exists concerns_title_trgm_idx
  on public.concerns using gin (title extensions.gin_trgm_ops);

-- 2. Include student_notification_deliveries in hourly notification pruning ----------------------
create or replace function edra_private.prune_notification_state() returns void
language sql security definer set search_path = '' as $$
  delete from public.notification_deliveries where id in (select id from public.notification_deliveries
    where state <> 'pending' and finished_at < clock_timestamp() - interval '7 days' limit 5000);
  delete from public.staff_notification_deliveries where id in (select id from public.staff_notification_deliveries
    where status in ('sent', 'skipped', 'failed') and updated_at < clock_timestamp() - interval '7 days' limit 5000);
  delete from public.student_notification_deliveries where id in (select id from public.student_notification_deliveries
    where status in ('sent', 'skipped', 'failed') and updated_at < clock_timestamp() - interval '7 days' limit 5000);
  delete from edra_private.concern_focus where seen_at < clock_timestamp() - interval '1 day';
$$;

revoke all on function edra_private.prune_notification_state() from public, anon, authenticated;

-- 3. Move inline quota/attendance_requests DELETE sweeps off the hot API request path ------------
create or replace function edra_private.record_quota_hit(p_actor uuid, p_bucket text, p_slot_start timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  total integer;
begin
  insert into public.api_rate_windows as w (actor_id, bucket, window_start, hits)
  values (p_actor, p_bucket, p_slot_start, 1)
  on conflict (actor_id, bucket, window_start) do update set hits = w.hits + 1
  returning hits into total;
  return total;
exception when others then
  return null;
end;
$$;

revoke all on function edra_private.record_quota_hit(uuid, text, timestamptz) from public, anon, authenticated;

create or replace function edra_private.prune_quota_and_attendance_requests() returns void
language sql security definer set search_path = '' as $$
  delete from public.api_rate_windows w where w.ctid in (
    select o.ctid from public.api_rate_windows o
    where o.window_start < now() - interval '1 hour'
    limit 5000 for update skip locked
  );
  delete from public.attendance_requests r where r.ctid in (
    select o.ctid from public.attendance_requests o
    where o.created_at < now() - interval '30 days'
    limit 5000 for update skip locked
  );
$$;

revoke all on function edra_private.prune_quota_and_attendance_requests() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'edra-quota-and-request-prune';
    perform cron.schedule('edra-quota-and-request-prune', '*/10 * * * *', 'select edra_private.prune_quota_and_attendance_requests()');
  end if;
end $$;

-- 4. Eliminate per-row JWT JSONB re-parsing in edra_auth.session_allowed() -----------------------
create or replace function edra_auth.session_allowed()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  raw_claims text;
  claims jsonb;
  sid uuid;
  uid uuid;
  limit_at timestamptz;
begin
  raw_claims := nullif(current_setting('request.jwt.claims', true), '');
  if raw_claims is null then
    return true;
  end if;
  -- Fast path: exact raw claims string already verified earlier in this transaction by check_request().
  if nullif(current_setting('edra.verified_session', true), '') is not null
     and current_setting('edra.verified_claims_raw', true) = raw_claims then
    return true;
  end if;
  begin
    claims := raw_claims::jsonb;
  exception when others then
    return false;
  end;
  if claims is null or claims->>'role' is distinct from 'authenticated' then
    return true;
  end if;
  if nullif(current_setting('edra.verified_claims_raw', true), '') is null
     and current_setting('edra.verified_session', true) = claims->>'session_id' then
    return true;
  end if;
  if jsonb_path_exists(claims, '$.amr[*] ? (@.method == "otp" || @.method == "recovery" || @.method == "magiclink")') then
    return false;
  end if;
  begin
    sid := (claims->>'session_id')::uuid;
    uid := (claims->>'sub')::uuid;
  exception when others then
    return false;
  end;
  if sid is null or uid is null then
    return false;
  end if;
  select s.not_after into limit_at from auth.sessions s where s.id = sid and s.user_id = uid;
  if not found then
    return false;
  end if;
  if limit_at is not null and limit_at <= now() then
    return false;
  end if;
  if exists (select 1 from edra_private.dev_accounts a where a.user_id = uid) then
    return edra_private.dev_session_authorized(sid, uid);
  end if;
  return true;
end;
$$;

create or replace function edra_auth.check_request()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  raw_claims text;
  claims jsonb;
begin
  if not edra_auth.session_allowed() then
    raise sqlstate 'PGRST' using
      message = json_build_object(
        'code', 'EDRA_SESSION_INACTIVE',
        'message', 'This session has ended or can only be used to set a new password. Sign in again.')::text,
      detail = json_build_object('status', 401, 'headers', json_build_object())::text;
  end if;
  raw_claims := nullif(current_setting('request.jwt.claims', true), '');
  if raw_claims is not null then
    claims := raw_claims::jsonb;
    if claims->>'role' = 'authenticated' and claims->>'session_id' is not null then
      perform pg_catalog.set_config('edra.verified_session', claims->>'session_id', true);
      perform pg_catalog.set_config('edra.verified_claims_raw', raw_claims, true);
    end if;
  end if;
end;
$$;

revoke all on function edra_auth.session_allowed() from public, anon, authenticated;
revoke all on function edra_auth.check_request() from public;
grant execute on function edra_auth.check_request() to anon, authenticated;

-- 5. InitPlan-cacheable active academy membership helper + hot SELECT RLS policies ---------------
create or replace function public.my_active_academy_ids()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when edra_auth.session_allowed() then coalesce(
      (select array_agg(m.academy_id)
       from public.academy_memberships m
       where m.user_id = (select auth.uid())
         and m.suspended_at is null),
      '{}'::uuid[]
    )
    else '{}'::uuid[]
  end;
$$;

revoke all on function public.my_active_academy_ids() from public, anon;
grant execute on function public.my_active_academy_ids() to authenticated;

create or replace function public.is_academy_member(target_academy_id uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select edra_auth.session_allowed() and exists (
    select 1
    from public.academy_memberships
    where academy_id = target_academy_id
      and user_id = (select auth.uid())
      and suspended_at is null
  );
$$;

create or replace function public.academy_role_for(target_academy_id uuid)
returns public.academy_role
language sql stable security definer set search_path = '' as $$
  select role
  from public.academy_memberships
  where academy_id = target_academy_id
    and user_id = (select auth.uid())
    and suspended_at is null
    and edra_auth.session_allowed();
$$;

-- Rewrite high-volume multi-row SELECT policies to use InitPlan-hoisted ScalarArrayOpExpr (explicit ::uuid[] guarantees array ANY)
alter policy academic_years_select_members on public.academic_years
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy groups_select_members on public.groups
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy schedules_select_members on public.schedules
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy slots_select_members on public.schedule_slots
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy sessions_select_members on public.schedule_sessions
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy occurrence_names_select_members on public.schedule_occurrence_names
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy annual_student_records_select_members on public.annual_student_records
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy sessions_select_members on public.sessions
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy attendance_sheets_select_members on public.attendance_sheets
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy assignments_select_members on public.assignments
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy exams_select_staff on public.exams
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy content_programs_staff on public.content_programs
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy content_lessons_staff on public.content_lessons
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy content_revisions_staff on public.content_revisions
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy content_assets_staff on public.content_assets
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy labels_select_staff on public.labels
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy content_curriculum_sections_staff on public.content_curriculum_sections
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));
alter policy content_curriculum_placements_staff on public.content_curriculum_placements
  using (academy_id = any((select public.my_active_academy_ids())::uuid[]));

-- Wrap bare auth.uid() in schedules_insert_staff while preserving full manager authority (owner, head_admin, admin)
alter policy schedules_insert_staff on public.schedules
  with check (
    created_by = (select auth.uid()) and (
      public.is_academy_manager(academy_id)
      or (public.academy_role_for(academy_id) = 'instructor' and kind = 'one_off')
    )
  );

-- 6. Server-side GROUP BY aggregation for group dependencies (replaces full-table fetchAllPages) -
create or replace function public.get_group_dependencies(p_academy_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'scheduled_group_ids', coalesce((
      select jsonb_agg(distinct s.group_id)
      from public.schedules s
      where s.academy_id = p_academy_id
        and s.group_id is not null
    ), '[]'::jsonb),
    'student_groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'group_id', g.primary_group_id,
        'active_count', g.active_count
      ))
      from (
        select r.primary_group_id, count(*) filter (where r.archived_at is null)::integer as active_count
        from public.annual_student_records r
        where r.academy_id = p_academy_id
          and r.primary_group_id is not null
        group by r.primary_group_id
      ) g
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.get_group_dependencies(uuid) from public, anon;
grant execute on function public.get_group_dependencies(uuid) to authenticated;
