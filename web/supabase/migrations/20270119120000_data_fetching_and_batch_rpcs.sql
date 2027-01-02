-- Non-destructive Phase 3 & Phase 5 RPCs and Realtime fan-out optimization:
-- 1. public.get_session_summary(uuid, uuid) — session metadata + roster_count without fetching full roster.
-- 2. public.get_level_student_counts(uuid, uuid, text[]) — single GROUP BY replacing N count queries.
-- 3. public.staff_invitation_link_ciphertexts(uuid, uuid[]) — single batched RPC replacing up to 1,000 N+1 RPCs.
-- 4. public.get_student_attendance_page(uuid, uuid, int, int) — year summary + paginated rows + session titles in 1 query.
-- 5. public.get_my_curriculum_unit(uuid, uuid, text) — single-unit curriculum read replacing 20-page full scan.
-- 6. public.get_record_placements(uuid, uuid[]) — single query replacing batched 100-id PostgREST loops.
-- 7. Batched service-role delivery completion & webhook status RPCs + lightweight idle cron check.
-- 8. Statement-level AFTER INSERT Realtime broadcast on concern_participants (eliminates O(N^2) fan-out on multi-add).

-- 1. Lightweight session summary + roster_count for bearer v1 session endpoints ------------------
create or replace function public.get_session_summary(p_academy_id uuid, p_session_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'session', to_jsonb(x),
    'roster_count', (
      select count(*)::integer
      from public.session_roster_entries en
      where en.session_id = x.id
    )
  )
  from (
    select s.id, s.academy_id, s.academic_year_id, s.schedule_id, s.schedule_title, s.schedule_kind,
      s.audience, s.group_id, s.group_name, s.level_id, gl.name as level_name, s.track_id, s.track_name,
      s.mandatory, s.location, s.started_at, s.started_by, s.started_by_name, s.auto_end_at,
      s.metadata_version,
      case when s.state = 'live' and s.auto_end_at <= now() then 'ended'::public.session_state else s.state end as state,
      case when s.state = 'live' and s.auto_end_at <= now() then s.auto_end_at else s.ended_at end as ended_at,
      case when s.state = 'live' and s.auto_end_at <= now() then 'auto'::public.session_end_reason else s.end_reason end as end_reason,
      s.ended_by, s.ended_by_name,
      s.archived_at, s.archived_by_name, s.archive_note
    from public.sessions s
    left join public.global_levels gl on gl.id = s.level_id
    where s.id = p_session_id and s.academy_id = p_academy_id
  ) x;
$$;

revoke all on function public.get_session_summary(uuid, uuid) from public, anon;
grant execute on function public.get_session_summary(uuid, uuid) to authenticated;

-- 2. Active student counts per level in one GROUP BY query ---------------------------------------
create or replace function public.get_level_student_counts(
  p_academy_id uuid,
  p_academic_year_id uuid,
  p_level_ids text[]
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(lvl, cnt), '{}'::jsonb)
  from (
    select u.lvl, coalesce(c.cnt, 0)::integer as cnt
    from unnest(coalesce(p_level_ids, '{}'::text[])) as u(lvl)
    left join (
      select r.level_id, count(*)::integer as cnt
      from public.annual_student_records r
      where r.academy_id = p_academy_id
        and r.academic_year_id = p_academic_year_id
        and r.archived_at is null
        and r.level_id = any(coalesce(p_level_ids, '{}'::text[]))
      group by r.level_id
    ) c on c.level_id = u.lvl
  ) q;
$$;

revoke all on function public.get_level_student_counts(uuid, uuid, text[]) from public, anon;
grant execute on function public.get_level_student_counts(uuid, uuid, text[]) to authenticated;

-- 3. Batched invitation link ciphertexts (replaces up to 1,000 individual RPCs) ------------------
create or replace function public.staff_invitation_link_ciphertexts(
  p_academy_id uuid,
  p_invitation_ids uuid[]
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  actor_role public.academy_role;
  result jsonb;
begin
  if p_academy_id is null or coalesce(cardinality(p_invitation_ids), 0) > 1000 then
    return '{}'::jsonb;
  end if;
  actor_role := public.academy_role_for(p_academy_id);
  if actor is null or actor_role is null then
    return '{}'::jsonb;
  end if;

  select coalesce(jsonb_object_agg(i.id::text, i.token_ciphertext), '{}'::jsonb)
  into result
  from public.staff_invitations i
  where i.academy_id = p_academy_id
    and i.id = any(p_invitation_ids)
    and i.status = 'pending'
    and i.expires_at > pg_catalog.clock_timestamp()
    and i.token_ciphertext is not null
    and public.staff_can_manage_invitation(actor, actor_role, i.role, i.created_by);

  return result;
end;
$$;

revoke all on function public.staff_invitation_link_ciphertexts(uuid, uuid[]) from public, anon;
grant execute on function public.staff_invitation_link_ciphertexts(uuid, uuid[]) to authenticated;

-- 4. Student attendance year summary + paginated rows with session titles in one query -----------
create or replace function public.get_student_attendance_page(
  p_academy_id uuid,
  p_record_id uuid,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with rec as (
    select r.id, r.academic_year_id
    from public.annual_student_records r
    where r.academy_id = p_academy_id and r.id = p_record_id
  ),
  all_rows as (
    select ca.session_id, ca.session_started_at, ca.status, ca.mandatory, ca.origin
    from public.counted_attendance ca
    join rec on rec.academic_year_id = ca.academic_year_id and rec.id = ca.annual_student_record_id
    where ca.academy_id = p_academy_id
  ),
  agg as (
    select
      count(*)::integer as total,
      count(*) filter (where mandatory and status = 'present')::integer as present,
      count(*) filter (where mandatory and status = 'late')::integer as late,
      count(*) filter (where mandatory and status = 'absent')::integer as absent,
      count(*) filter (where mandatory and status = 'excused')::integer as excused,
      count(*) filter (where mandatory and status = 'unknown')::integer as unknown
    from all_rows
  ),
  paged as (
    select a.session_id, s.schedule_title as title, a.session_started_at as started_at,
           a.status, a.mandatory, a.origin
    from all_rows a
    left join public.sessions s on s.id = a.session_id and s.academy_id = p_academy_id
    order by a.session_started_at desc, a.session_id
    limit greatest(1, least(coalesce(p_limit, 50), 100))
    offset greatest(0, coalesce(p_offset, 0))
  )
  select jsonb_build_object(
    'academic_year_id', rec.academic_year_id,
    'total', agg.total,
    'summary', jsonb_build_object(
      'present', agg.present,
      'late', agg.late,
      'absent', agg.absent,
      'excused', agg.excused,
      'unknown', agg.unknown,
      'rate', case when (agg.present + agg.late + agg.absent) > 0
        then ((agg.present + agg.late)::double precision / (agg.present + agg.late + agg.absent)::double precision) * 100.0
        else null end
    ),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'session_id', p.session_id,
        'title', p.title,
        'started_at', p.started_at,
        'status', p.status,
        'mandatory', p.mandatory,
        'origin', p.origin
      ) order by p.started_at desc, p.session_id)
      from paged p
    ), '[]'::jsonb)
  )
  from rec cross join agg;
$$;

revoke all on function public.get_student_attendance_page(uuid, uuid, integer, integer) from public, anon;
grant execute on function public.get_student_attendance_page(uuid, uuid, integer, integer) to authenticated;

-- 5. Single-unit student curriculum read (avoids scanning up to 2,000 lessons across 20 pages) ---
create or replace function public.get_my_curriculum_unit(
  p_academy_id uuid,
  p_unit_id uuid,
  p_scope text default 'mine'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  year_id uuid;
  record_id uuid;
  result jsonb;
begin
  if edra_auth.session_allowed() is not true or auth.uid() is null then
    raise exception 'student_unavailable';
  end if;
  if p_unit_id is null or p_scope is null or p_scope not in ('mine', 'all') then
    raise exception 'validation';
  end if;
  select id into year_id from public.academic_years where academy_id = p_academy_id and closed_at is null;
  record_id := edra_private.student_caller_record(p_academy_id, year_id);
  if record_id is null then
    raise exception 'student_unavailable';
  end if;

  with visible as (
    select * from edra_private.my_curriculum_rows(p_academy_id, record_id, p_scope = 'all')
    where path -> 0 ->> 'id' = p_unit_id::text
  ), blockers as (
    select b.* from (
      select distinct l.program_id
      from public.content_lessons l
      join visible v on v.lesson_id = l.id and v.published
    ) g
    cross join lateral edra_private.lesson_order_blockers(p_academy_id, g.program_id, record_id) b
  ), activity as (
    select p.lesson_id, max(p.updated_at) as active_at
    from edra_private.content_video_progress p
    where p.annual_record_id = record_id
      and p.lesson_id in (select lesson_id from visible)
    group by p.lesson_id
  ), resume as (
    select v.lesson_id, v.path, a.active_at
    from visible v
    join activity a on a.lesson_id = v.lesson_id
    cross join lateral (select edra_private.content_lesson_progress(v.lesson_id, record_id, v.document) as progress) g
    where v.access ->> 'status' = 'active'
      and not exists (select 1 from blockers b where b.lesson_id = v.lesson_id)
      and coalesce((g.progress ->> 'completed')::integer, 0) < coalesce((g.progress ->> 'total')::integer, 0)
    order by a.active_at desc, v.sort_key
    limit 1
  )
  select jsonb_build_object(
    'lessons', coalesce((
      select jsonb_agg(
        case when p.published then jsonb_build_object(
          'id', p.lesson_id,
          'title', p.title,
          'path', p.path,
          'publishedAt', p.published_at,
          'access', p.access,
          'progress', edra_private.content_lesson_progress(p.lesson_id, record_id, p.document),
          'blocker', (select jsonb_build_object('lessonId', b.blocker_id, 'title', b.blocker_title) from blockers b where b.lesson_id = p.lesson_id),
          'type', (select jsonb_build_object('id', t.id, 'name', t.name) from public.content_types t where t.id::text = p.document ->> 'typeId' and t.academy_id = p_academy_id),
          'artworks', edra_private.curriculum_lesson_artworks(p_academy_id, p.lesson_id, p.path),
          'upcoming', null
        ) else jsonb_build_object(
          'id', p.lesson_id,
          'title', p.title,
          'path', p.path,
          'artworks', edra_private.curriculum_lesson_artworks(p_academy_id, p.lesson_id, p.path),
          'upcoming', jsonb_build_object('scheduledFor', p.upcoming -> 'scheduledFor')
        ) end
        order by p.sort_key
      )
      from visible p
    ), '[]'::jsonb),
    'total', (select count(*)::integer from visible),
    'hasMore', false,
    'resume', (
      select jsonb_build_object(
        'id', r.lesson_id,
        'at', r.active_at,
        'expand', coalesce((select jsonb_agg(s -> 'id') from jsonb_array_elements(r.path) s), '[]'::jsonb)
      )
      from resume r
    ),
    'spotlight', null
  ) into result;

  return result;
end;
$$;

revoke all on function public.get_my_curriculum_unit(uuid, uuid, text) from public, anon;
grant execute on function public.get_my_curriculum_unit(uuid, uuid, text) to authenticated;

-- 6. Single-query record placement lookup (replaces batched 100-id PostgREST loops) --------------
create or replace function public.get_record_placements(p_academy_id uuid, p_record_ids uuid[])
returns table (
  id uuid,
  primary_group_id uuid,
  track_id uuid,
  track_name text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.id, r.primary_group_id, r.track_id, t.name as track_name
  from public.annual_student_records r
  left join public.academy_tracks t on t.id = r.track_id and t.academy_id = r.academy_id
  where r.academy_id = p_academy_id
    and r.id = any(coalesce(p_record_ids, '{}'::uuid[]));
$$;

revoke all on function public.get_record_placements(uuid, uuid[]) from public, anon;
grant execute on function public.get_record_placements(uuid, uuid[]) to authenticated;

-- 7. Service-role batched background completion & idle work-check RPCs ---------------------------
create or replace function public.complete_notification_deliveries_batch(p_results jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  processed integer := 0;
begin
  if jsonb_typeof(p_results) <> 'array' then return 0; end if;
  for item in select * from jsonb_array_elements(p_results) loop
    perform public.complete_notification_delivery(
      (item->>'delivery_id')::uuid,
      item->>'outcome',
      (item->>'status')::integer,
      (item->>'retry_after')::integer
    );
    processed := processed + 1;
  end loop;
  return processed;
end;
$$;

revoke all on function public.complete_notification_deliveries_batch(jsonb) from public, anon, authenticated;
grant execute on function public.complete_notification_deliveries_batch(jsonb) to service_role;

create or replace function public.complete_staff_notification_deliveries_batch(p_results jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  processed integer := 0;
begin
  if jsonb_typeof(p_results) <> 'array' then return 0; end if;
  for item in select * from jsonb_array_elements(p_results) loop
    perform public.complete_staff_notification_delivery(
      (item->>'delivery_id')::uuid,
      item->>'outcome',
      (item->>'status')::integer,
      (item->>'retry_after')::integer
    );
    processed := processed + 1;
  end loop;
  return processed;
end;
$$;

revoke all on function public.complete_staff_notification_deliveries_batch(jsonb) from public, anon, authenticated;
grant execute on function public.complete_staff_notification_deliveries_batch(jsonb) to service_role;

create or replace function public.complete_student_notification_deliveries_batch(p_results jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  processed integer := 0;
begin
  if jsonb_typeof(p_results) <> 'array' then return 0; end if;
  for item in select * from jsonb_array_elements(p_results) loop
    perform public.complete_student_notification_delivery(
      (item->>'delivery_id')::uuid,
      item->>'outcome',
      (item->>'status')::integer,
      (item->>'retry_after')::integer
    );
    processed := processed + 1;
  end loop;
  return processed;
end;
$$;

revoke all on function public.complete_student_notification_deliveries_batch(jsonb) from public, anon, authenticated;
grant execute on function public.complete_student_notification_deliveries_batch(jsonb) to service_role;

create or replace function public.complete_parent_message_attempts_batch(p_results jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  processed integer := 0;
begin
  if jsonb_typeof(p_results) <> 'array' then return 0; end if;
  for item in select * from jsonb_array_elements(p_results) loop
    perform public.complete_parent_message_attempt(
      (item->>'attempt_id')::uuid,
      item->>'outcome',
      item->>'provider_message_id',
      item->>'error_code',
      item->>'error_detail',
      item->>'block'
    );
    processed := processed + 1;
  end loop;
  return processed;
end;
$$;

revoke all on function public.complete_parent_message_attempts_batch(jsonb) from public, anon, authenticated;
grant execute on function public.complete_parent_message_attempts_batch(jsonb) to service_role;

create or replace function public.record_parent_message_statuses_batch(p_events jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  recorded integer := 0;
begin
  if jsonb_typeof(p_events) <> 'array' then return 0; end if;
  for item in select * from jsonb_array_elements(p_events) loop
    if public.record_parent_message_status(
      item->>'event_key',
      item->>'provider_message_id',
      nullif(item->>'attempt_id', '')::uuid,
      item->>'status',
      item->>'error_code',
      item->>'error_detail',
      nullif(item->>'academy_id', '')::uuid
    ) then
      recorded := recorded + 1;
    end if;
  end loop;
  return recorded;
end;
$$;

revoke all on function public.record_parent_message_statuses_batch(jsonb) from public, anon, authenticated;
grant execute on function public.record_parent_message_statuses_batch(jsonb) to service_role;

-- Single lightweight EXISTS probe for the 1-minute cron tick to skip empty worker queues.
-- Covers due sends, retries, expired sending/delivery leases, withdrawn announcement purges,
-- and held draft announcements whose linked record has been released.
create or replace function public.check_pending_background_work()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'web_push', exists (
      select 1 from public.notification_deliveries
      where state = 'pending'
        and next_attempt_at <= clock_timestamp()
        and (lease_until is null or lease_until <= clock_timestamp())
    ),
    'staff_push', exists (
      select 1 from public.staff_notification_deliveries
      where (status = 'pending' and next_attempt_at <= clock_timestamp())
         or (status = 'leased' and leased_until <= clock_timestamp())
    ),
    'student_push', exists (
      select 1 from public.student_notification_deliveries
      where ((status = 'pending' and next_attempt_at <= clock_timestamp())
             or (status = 'leased' and leased_until <= clock_timestamp()))
        and expires_at > clock_timestamp()
        and attempts < 5
    ),
    'announcements', (
      exists (
        select 1 from public.announcements
        where state = 'scheduled' and scheduled_for <= clock_timestamp()
      )
      or exists (
        select 1 from public.announcements
        where state = 'withdrawn' and withdrawn_at <= clock_timestamp() - interval '5 minutes'
      )
      or exists (
        select 1 from public.announcements
        where state = 'draft'
          and publish_on_id is not null
          and edra_private.announcement_record_released(academy_id, publish_on_kind, publish_on_id)
      )
    ),
    'parent_messages', (
      exists (
        select 1 from public.parent_messages
        where status = 'queued' and next_attempt_at <= clock_timestamp()
      )
      or exists (
        select 1 from public.parent_messages
        where status = 'sending' and lease_until < clock_timestamp()
      )
    )
  );
$$;

revoke all on function public.check_pending_background_work() from public, anon, authenticated;
grant execute on function public.check_pending_background_work() to service_role;

-- 8. Eliminate O(N^2) Realtime broadcast fan-out on multi-row concern_participants INSERTs ---------
create or replace function edra_private.broadcast_concern_participants_inserted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec record;
begin
  for rec in
    select distinct academy_id, concern_id
    from inserted
  loop
    perform edra_private.notify_concern(rec.academy_id, rec.concern_id, 'participants', '{}');
  end loop;
  return null;
end;
$$;

revoke all on function edra_private.broadcast_concern_participants_inserted() from public, anon, authenticated;

drop trigger if exists concern_participants_broadcast on public.concern_participants;
create trigger concern_participants_broadcast_insert
  after insert on public.concern_participants
  referencing new table as inserted
  for each statement
  execute function edra_private.broadcast_concern_participants_inserted();

create trigger concern_participants_broadcast_update
  after update on public.concern_participants
  for each row
  execute function edra_private.broadcast_concern_participant();
