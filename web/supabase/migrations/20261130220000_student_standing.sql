-- Student academic standing badge and trend, derived from official announced assessment results
-- (latest published non-archived assignment and exam snapshots in the student's annual record).
-- Preserves the 14-argument list_student_records signature and adds sortable `standing`.
begin;

create or replace function edra_private.standing_tier_info(p_score numeric)
returns table (tier text, rank integer)
language sql
immutable
set search_path = ''
as $$
  select
    case
      when p_score >= 95 then 'A+'
      when p_score >= 85 then 'A'
      when p_score >= 75 then 'B'
      when p_score >= 65 then 'C'
      when p_score >= 50 then 'D'
      else 'F'
    end,
    case
      when p_score >= 95 then 6
      when p_score >= 85 then 5
      when p_score >= 75 then 4
      when p_score >= 65 then 3
      when p_score >= 50 then 2
      else 1
    end;
$$;
revoke all on function edra_private.standing_tier_info(numeric) from public, anon, authenticated;

-- Computes one annual record's current standing tier and trend over up to the latest 4 announced
-- results compared against the up-to-4 window prior to the newest result.
create or replace function edra_private.student_standing(p_academy_id uuid, p_academic_year_id uuid, p_record_id uuid)
returns table (standing jsonb, sort_score numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with results as (
    select (p.total / p.max_score) * 100.0 as pct, p.published_at, p.id
    from public.assignment_recipients x
    join public.assignments a on a.id = x.assignment_id
    join public.assignment_result_publications p
      on p.assignment_id = x.assignment_id
      and p.annual_student_record_id = x.annual_student_record_id
      and p.revision = x.published_revision
    where x.annual_student_record_id = p_record_id
      and x.academy_id = p_academy_id
      and x.published_revision > 0
      and a.academy_id = p_academy_id
      and a.academic_year_id = p_academic_year_id
      and a.archived_at is null
      and p.work_status <> 'excused'
      and p.max_score > 0
    union all
    select (p.total / p.max_score) * 100.0 as pct, p.published_at, p.id
    from public.exam_work w
    join public.exams e on e.id = w.exam_id
    join public.exam_result_publications p
      on p.exam_id = w.exam_id
      and p.annual_student_record_id = w.annual_student_record_id
      and p.revision = w.published_revision
    where w.annual_student_record_id = p_record_id
      and w.academy_id = p_academy_id
      and w.academic_year_id = p_academic_year_id
      and w.published_revision > 0
      and e.archived_at is null
      and p.max_score > 0
  ),
  numbered as (
    select pct, row_number() over (order by published_at desc, id desc) as rn, count(*) over () as total_count
    from results
  ),
  agg as (
    select
      round(avg(pct) filter (where rn between 1 and 4), 1) as curr_score,
      round(avg(pct) filter (where rn between 2 and 5), 1) as prev_score,
      max(total_count)::integer as result_count
    from numbered
    where rn <= 5
  ),
  tiered as (
    select
      a.curr_score,
      a.prev_score,
      a.result_count,
      ct.tier as curr_tier,
      ct.rank as curr_rank,
      pt.tier as prev_tier,
      pt.rank as prev_rank
    from agg a
    left join lateral edra_private.standing_tier_info(a.curr_score) ct on a.curr_score is not null
    left join lateral edra_private.standing_tier_info(a.prev_score) pt on a.prev_score is not null
  )
  select
    case
      when t.curr_score is null then null::jsonb
      else jsonb_build_object(
        'tier', t.curr_tier,
        'previous_tier', t.prev_tier,
        'trend', case
          when t.prev_score is null then 'steady'
          when (t.curr_rank - t.prev_rank) >= 2
            or ((t.curr_rank - t.prev_rank) >= 1 and (t.curr_score - t.prev_score) >= 12)
            or (t.curr_score - t.prev_score) >= 15 then 'up_fast'
          when (t.curr_rank - t.prev_rank) >= 1
            or (t.curr_score - t.prev_score) >= 5 then 'up'
          when (t.curr_rank - t.prev_rank) <= -2
            or ((t.curr_rank - t.prev_rank) <= -1 and (t.curr_score - t.prev_score) <= -12)
            or (t.curr_score - t.prev_score) <= -15 then 'down_fast'
          when (t.curr_rank - t.prev_rank) <= -1
            or (t.curr_score - t.prev_score) <= -5 then 'down'
          else 'steady'
        end,
        'score', t.curr_score::double precision,
        'previous_score', t.prev_score::double precision,
        'result_count', t.result_count
      )
    end as standing,
    t.curr_score as sort_score
  from tiered t;
$$;
revoke all on function edra_private.student_standing(uuid, uuid, uuid) from public, anon, authenticated;

-- Staff read for one annual student record's standing badge.
create or replace function public.get_student_standing(p_academy_id uuid, p_record_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_year_id uuid;
begin
  if p_academy_id is null or p_record_id is null or not public.is_academy_member(p_academy_id) then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  select r.academic_year_id into v_year_id
  from public.annual_student_records r
  where r.academy_id = p_academy_id and r.id = p_record_id;
  if v_year_id is null then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;
  return (select s.standing from edra_private.student_standing(p_academy_id, v_year_id, p_record_id) s);
end;
$$;
revoke all on function public.get_student_standing(uuid, uuid) from public, anon;
grant execute on function public.get_student_standing(uuid, uuid) to authenticated;

create or replace function public.list_student_records(
  p_academy_id uuid,
  p_academic_year_id uuid,
  p_search text,
  p_status text,
  p_level_id text,
  p_track text,
  p_group text,
  p_participation_type text,
  p_sorts jsonb,
  p_page_index integer,
  p_page_size integer,
  p_label_ids uuid[] default null,
  p_unlabeled boolean default false,
  p_access text default null
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $function$
declare
  term text := nullif(pg_catalog.btrim(coalesce(p_search, '')), '');
  pattern text;
  digits text;
  status text := coalesce(p_status, 'active');
  label_ids uuid[] := coalesce(p_label_ids, '{}');
  sort jsonb;
  sort_id text;
  sort_expr text;
  order_sql text := '';
  seen text[] := '{}';
  sort_standing boolean := false;
  from_sql text;
  where_sql text;
  total bigint;
  page jsonb;
begin
  if not public.is_academy_member(p_academy_id) then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  if p_page_size is null or p_page_size not in (10, 20, 50, 100) or p_page_index is null or p_page_index < 0
    or status not in ('active', 'archived', 'all')
    or (p_participation_type is not null and p_participation_type not in ('in_person', 'online_only'))
    or (p_sorts is not null and (jsonb_typeof(p_sorts) <> 'array' or jsonb_array_length(p_sorts) > 3))
    or p_unlabeled is null or cardinality(label_ids) > 100 or (p_unlabeled and cardinality(label_ids) > 0)
    or (p_access is not null and p_access not in ('suspended', 'has_access')) then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;

  if term is not null then
    term := left(term, 100);
    pattern := '%' || replace(replace(replace(term, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    if term ~ '^[+0-9[:space:]().-]+$' then
      digits := pg_catalog.regexp_replace(term, '[^0-9]', '', 'g');
      if digits like '00%' then digits := substr(digits, 3);
      elsif digits like '0%' then digits := substr(digits, 2);
      end if;
      digits := nullif(digits, '');
    end if;
  end if;

  for sort in select value from jsonb_array_elements(coalesce(p_sorts, '[]'::jsonb)) loop
    sort_id := sort ->> 'id';
    if sort_id = any(seen) then raise exception using errcode = 'P0001', message = 'validation'; end if;
    seen := seen || sort_id;
    if sort_id = 'standing' then sort_standing := true; end if;
    sort_expr := case sort_id
      when 'name' then 'lower(r.full_name)'
      when 'studentPhone' then 'r.student_phone'
      when 'parentPhone' then 'r.parent_phone'
      when 'level' then 'al.sort_order'
      when 'track' then 'lower(edra_private.track_label(r.track_id,r.academic_year_id))'
      when 'group' then 'lower(g.name)'
      when 'participationType' then 'r.participation_type'
      when 'standing' then 'st.sort_score'
      when 'status' then '(r.archived_at is not null)'
      when 'createdAt' then 'r.created_at'
    end;
    if sort_expr is null or jsonb_typeof(sort -> 'desc') is distinct from 'boolean' then
      raise exception using errcode = 'P0001', message = 'validation';
    end if;
    order_sql := order_sql || sort_expr || case when (sort ->> 'desc')::boolean then ' desc' else ' asc' end || ' nulls last, ';
  end loop;
  if order_sql = '' then order_sql := 'lower(r.full_name) asc, '; end if;
  order_sql := order_sql || 'r.id asc';

  from_sql := $q$
    from public.annual_student_records r
    join public.academy_levels al on al.academy_id = r.academy_id and al.level_id = r.level_id
    join public.global_levels gl on gl.id = r.level_id
    left join public.academy_tracks t on t.id = r.track_id
    left join public.groups g on g.id = r.primary_group_id
    join public.academy_student_profiles p on p.id = r.academy_student_profile_id and p.academy_id = r.academy_id
  $q$;

  where_sql := $q$
    where r.academy_id = $1 and r.academic_year_id = $2
      and ($3 = 'all' or ($3 = 'active') = (r.archived_at is null))
      and ($4::text is null or r.level_id = $4)
      and ($5::text is null or ($5 = 'none' and r.track_id is null) or r.track_id::text = $5)
      and ($6::text is null or ($6 = 'none' and r.primary_group_id is null) or r.primary_group_id::text = $6)
      and ($7::text is null or r.participation_type::text = $7)
      and ($8::text is null
        or r.full_name ilike $8 or gl.name ilike $8 or edra_private.track_label(r.track_id,r.academic_year_id) ilike $8 or g.name ilike $8
        or r.student_phone ilike $8 or r.parent_phone ilike $8
        or exists (
          select 1 from public.student_code_settings s
          join public.student_code_assignments a on a.academy_id = s.academy_id
          where s.academy_id = r.academy_id and s.enabled
            and a.annual_student_record_id = r.id and a.academic_year_id = r.academic_year_id
            and a.retired_at is null and a.code ilike $8
        )
        or ($9::text is not null and (r.student_phone like '%' || $9 || '%' or r.parent_phone like '%' || $9 || '%')))
      and (cardinality($10::uuid[]) = 0 or exists (
        select 1 from public.annual_student_record_labels sl where sl.annual_student_record_id = r.id and sl.label_id = any($10::uuid[])))
      and (not $11::boolean or not exists (
        select 1 from public.annual_student_record_labels sl where sl.annual_student_record_id = r.id))
      and ($14::text is null
        or ($14 = 'suspended' and p.access_suspended_at is not null)
        or ($14 = 'has_access' and p.user_id is not null and p.access_suspended_at is null and r.archived_at is null))
  $q$;

  execute 'select count(*) ' || from_sql || where_sql into total
    using p_academy_id, p_academic_year_id, status, p_level_id, p_track, p_group, p_participation_type, pattern, digits, label_ids, p_unlabeled,
      null::integer, null::integer, p_access;

  if sort_standing then
    execute format($q$
      select coalesce(jsonb_agg(to_jsonb(x) - 'ord' order by x.ord), '[]'::jsonb) from (
        select row_number() over (order by %1$s) as ord,
          r.id, r.academy_student_profile_id, r.full_name, r.student_phone, r.parent_phone,
          r.level_id, gl.name as level_name, r.track_id, edra_private.track_label(r.track_id,r.academic_year_id) as track_name,
          r.primary_group_id, g.name as group_name, r.participation_type,
          r.archived_at, r.created_at, r.updated_at, r.version,
          case when p.user_id is null then 'not_connected'
            when r.archived_at is not null or p.access_suspended_at is not null then 'suspended'
            else 'connected' end as online_account,
          p.access_suspended_at is not null as manually_suspended,
          p.access_suspension_revision as suspension_revision,
          edra_private.student_account_name(p.id) as account_name,
          coalesce((select jsonb_agg(sl.label_id) from public.annual_student_record_labels sl where sl.annual_student_record_id = r.id), '[]'::jsonb) as label_ids,
          st.standing as standing
        %2$s
        left join lateral edra_private.student_standing(r.academy_id, r.academic_year_id, r.id) st on true
        %3$s
        order by %1$s
        limit $12 offset $13
      ) x
    $q$, order_sql, from_sql, where_sql) into page
      using p_academy_id, p_academic_year_id, status, p_level_id, p_track, p_group, p_participation_type, pattern, digits, label_ids, p_unlabeled,
        p_page_size, p_page_index * p_page_size, p_access;
  else
    execute format($q$
      select coalesce(jsonb_agg(to_jsonb(x) - 'ord' order by x.ord), '[]'::jsonb) from (
        select row_page.*,
          (edra_private.student_standing($1, $2, row_page.id)).standing as standing
        from (
          select row_number() over (order by %1$s) as ord,
            r.id, r.academy_student_profile_id, r.full_name, r.student_phone, r.parent_phone,
            r.level_id, gl.name as level_name, r.track_id, edra_private.track_label(r.track_id,r.academic_year_id) as track_name,
            r.primary_group_id, g.name as group_name, r.participation_type,
            r.archived_at, r.created_at, r.updated_at, r.version,
            case when p.user_id is null then 'not_connected'
              when r.archived_at is not null or p.access_suspended_at is not null then 'suspended'
              else 'connected' end as online_account,
            p.access_suspended_at is not null as manually_suspended,
            p.access_suspension_revision as suspension_revision,
            edra_private.student_account_name(p.id) as account_name,
            coalesce((select jsonb_agg(sl.label_id) from public.annual_student_record_labels sl where sl.annual_student_record_id = r.id), '[]'::jsonb) as label_ids
          %2$s
          %3$s
          order by %1$s
          limit $12 offset $13
        ) row_page
      ) x
    $q$, order_sql, from_sql, where_sql) into page
      using p_academy_id, p_academic_year_id, status, p_level_id, p_track, p_group, p_participation_type, pattern, digits, label_ids, p_unlabeled,
        p_page_size, p_page_index * p_page_size, p_access;
  end if;

  return jsonb_build_object('rows', page, 'total', total);
end;
$function$;

commit;
