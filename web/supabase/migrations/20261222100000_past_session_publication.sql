-- Session History: each ended session's attendance publication state, and an optional filter on it, so
-- History can show and find drafts and pending corrections without opening every session. Additive: the
-- rows gain `publication` and `publication_count`; `p_publication` defaults to NULL (no filter), so existing
-- named and positional callers are unchanged. The state is the attendance sheet's own rule (see
-- `src/modules/attendance/data.ts`): never finalized → unpublished; finalized and every draft value matches
-- its official value → published; otherwise pending_corrections.
drop function public.list_past_sessions(uuid, text, date, date, timestamptz, uuid, integer, text);

create function public.list_past_sessions(
  p_academy_id uuid, p_search text, p_from date, p_to date, p_before_started_at timestamptz, p_before_id uuid,
  p_limit integer, p_archive text default 'active', p_publication text default null
)
returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_publication is not null and p_publication not in ('unpublished', 'published', 'pending_corrections') then
    raise exception 'validation';
  end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.started_at desc, x.id desc), '[]'::jsonb) from (
      select s.id, s.academy_id, a.name as academy_name, a.slug as academy_slug, s.academic_year_id,
        s.schedule_id, s.schedule_title, s.schedule_kind, s.audience, s.group_id, s.group_name,
        s.level_id, gl.name as level_name, s.track_id, s.track_name, s.mandatory, s.location,
        'ended'::public.session_state as state, s.started_at, s.started_by, s.started_by_name,
        s.auto_end_at, s.metadata_version,
        case when s.state = 'live' then s.auto_end_at else s.ended_at end as ended_at,
        s.ended_by_name,
        case when s.state = 'live' then 'auto'::public.session_end_reason else s.end_reason end as end_reason,
        s.archived_at, s.archived_by_name,
        (select count(*) from public.session_roster_entries e where e.session_id = s.id) as roster_count,
        (select count(*) from public.session_roster_entries e
          join public.attendance_records r on r.session_id = e.session_id and r.annual_student_record_id = e.annual_student_record_id
          where e.session_id = s.id and r.status in ('present', 'late')) as attended_count,
        coalesce(sh.publication_count, 0) as publication_count,
        p.publication
      from public.sessions s
      join public.academies a on a.id = s.academy_id
      left join public.global_levels gl on gl.id = s.level_id
      left join public.attendance_sheets sh on sh.session_id = s.id
      cross join lateral (
        select case
          when coalesce(sh.publication_count, 0) = 0 then 'unpublished'
          when exists (
            select 1 from public.session_roster_entries e
            join public.attendance_records r on r.session_id = e.session_id and r.annual_student_record_id = e.annual_student_record_id
            where e.session_id = s.id and r.status <> coalesce(r.published_status, 'unknown')
          ) then 'pending_corrections'
          else 'published'
        end as publication
      ) p
      where (s.state = 'ended' or s.auto_end_at <= now())
        and case coalesce(p_archive, 'active')
          when 'active' then s.archived_at is null
          when 'archived' then s.archived_at is not null
          when 'all' then true
        end
        and (p_publication is null or p.publication = p_publication)
        and (p_academy_id is null or s.academy_id = p_academy_id)
        and (p_from is null or (s.started_at at time zone 'Africa/Cairo')::date >= p_from)
        and (p_to is null or (s.started_at at time zone 'Africa/Cairo')::date <= p_to)
        and (p_before_started_at is null or (s.started_at, s.id) < (p_before_started_at, p_before_id))
        and (
          nullif(btrim(p_search), '') is null
          or concat_ws(' ', s.schedule_title, s.group_name, gl.name, s.track_name, s.started_by_name)
            ilike '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%'
        )
      order by s.started_at desc, s.id desc
      limit least(greatest(coalesce(p_limit, 50), 1), 100)
    ) x
  );
end $$;

revoke all on function public.list_past_sessions(uuid, text, date, date, timestamptz, uuid, integer, text, text) from public, anon;
grant execute on function public.list_past_sessions(uuid, text, date, date, timestamptz, uuid, integer, text, text) to authenticated;
