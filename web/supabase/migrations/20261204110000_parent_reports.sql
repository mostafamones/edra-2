-- Parent reports (docs/product/domains/parent-reports.md, report-metrics.md).
--
-- Secret links: one current link per annual record, bound to its academy, student and year. Tokens
-- are stored like booking links: in a table no API role can read, revealed only to managers through
-- get_parent_report_link. Replacing or revoking a link closes it permanently; the scope is resolved
-- from the link on every request. A link opens only while its record is unarchived and its year
-- open; online suspension does not matter. Restoring the record reactivates the current link.
--
-- One projection (edra_private.parent_report) serves the public link and the staff preview, which
-- authorize separately. It returns only the fields the parent sees: finalized counted attendance,
-- counted replacement recoveries, the latest announced version of each result (archived assessments
-- included) and published-unit completion over the complete eligible scope.

begin;

create table public.parent_report_links (
  id uuid primary key default gen_random_uuid(),
  academy_id uuid not null,
  academic_year_id uuid not null,
  annual_student_record_id uuid not null,
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{43}$'),
  created_at timestamptz not null default clock_timestamp(),
  created_by uuid not null references public.profiles (id),
  closed_at timestamptz,
  closed_by uuid references public.profiles (id),
  closed_reason text check (closed_reason in ('replaced', 'revoked')),
  constraint parent_report_links_closed_shape check ((closed_at is null) = (closed_by is null) and (closed_at is null) = (closed_reason is null)),
  foreign key (academy_id, academic_year_id, annual_student_record_id)
    references public.annual_student_records (academy_id, academic_year_id, id)
);
create unique index parent_report_links_current on public.parent_report_links (annual_student_record_id) where closed_at is null;

-- Links are never deleted and a closed link never reopens.
create function edra_private.protect_parent_report_link() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.closed_at is not null or new.token <> old.token
    or (new.academy_id, new.academic_year_id, new.annual_student_record_id, new.created_at, new.created_by)
      is distinct from (old.academy_id, old.academic_year_id, old.annual_student_record_id, old.created_at, old.created_by) then
    raise exception using errcode = 'P0001', message = 'validation', hint = 'Report links are preserved.';
  end if;
  return new;
end $$;
create trigger parent_report_links_history before update or delete on public.parent_report_links
for each row execute function edra_private.protect_parent_report_link();

alter table public.parent_report_links enable row level security;
revoke all on public.parent_report_links from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Projection

create function edra_private.parent_report_result(p_type text, p_id uuid, p_title text, p_total numeric, p_max numeric,
  p_first_at timestamptz, p_at timestamptz, p_revision integer, p_previous numeric) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('type', p_type, 'id', p_id, 'title', p_title, 'score', p_total, 'maxScore', p_max,
    'percent', round(p_total / p_max * 100, 4), 'announcedAt', p_first_at, 'updatedAt', p_at,
    'corrected', p_revision > 1, 'previousScore', p_previous);
$$;

-- Latest announced version of each result: assignments with recorded work, every announced exam.
create function edra_private.parent_report_results(p_record uuid) returns setof jsonb
language sql stable security definer set search_path = '' as $$
  select edra_private.parent_report_result('assignment', a.id, a.title, p.total, p.max_score, f.published_at,
      p.published_at, p.revision, p.previous_total)
  from public.assignment_recipients x
  join public.assignments a on a.id = x.assignment_id
  join public.assignment_result_publications p on p.assignment_id = x.assignment_id
    and p.annual_student_record_id = x.annual_student_record_id and p.revision = x.published_revision
  join public.assignment_result_publications f on f.assignment_id = x.assignment_id
    and f.annual_student_record_id = x.annual_student_record_id and f.revision = 1
  -- Missing, excused and unsubmitted work is not a result; a recorded zero is.
  where x.annual_student_record_id = p_record and p.work_status in ('submitted', 'late')
  union all
  select edra_private.parent_report_result('exam', z.id, z.title, p.total, p.max_score, f.published_at,
      p.published_at, p.revision, v.total)
  from public.exam_work w
  join public.exams z on z.id = w.exam_id
  join public.exam_result_publications p on p.exam_id = w.exam_id
    and p.annual_student_record_id = w.annual_student_record_id and p.revision = w.published_revision
  join public.exam_result_publications f on f.exam_id = w.exam_id
    and f.annual_student_record_id = w.annual_student_record_id and f.revision = 1
  left join public.exam_result_publications v on v.id = p.previous_publication_id
  where w.annual_student_record_id = p_record and w.published_revision > 0;
$$;

-- Saturday-based Cairo week of a timestamp.
create function edra_private.parent_report_week(p_at timestamptz) returns date
language sql immutable set search_path = '' as $$
  select d - ((extract(isodow from d)::int + 1) % 7) from (select (p_at at time zone 'Africa/Cairo')::date as d) x;
$$;

create function edra_private.parent_report_attendance(p_record uuid, p_before timestamptz, p_before_id uuid, p_limit integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('sessionId', c.session_id, 'title', s.schedule_title,
      'startedAt', c.session_started_at, 'status', c.status, 'mandatory', c.mandatory,
      'recovered', exists (select 1 from public.counted_replacements r where r.original_session_id = c.session_id
        and r.annual_student_record_id = p_record)) order by c.session_started_at desc, c.session_id desc), '[]'::jsonb)
  from (
    select * from public.counted_attendance c
    where c.annual_student_record_id = p_record and c.status <> 'unknown'
      and (p_before is null or (c.session_started_at, c.session_id) < (p_before, p_before_id))
    order by c.session_started_at desc, c.session_id desc limit p_limit
  ) c join public.sessions s on s.id = c.session_id;
$$;

create function edra_private.parent_report(r public.annual_student_records) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  in_person boolean := r.participation_type = 'in_person';
  results jsonb; attendance jsonb := null; latest jsonb; learning jsonb; week_end date; report_until timestamptz;
begin
  select coalesce(jsonb_agg(x), '[]'::jsonb) into results from edra_private.parent_report_results(r.id) x;

  if in_person then
    -- The last eight weeks up to today, or up to the end of a closed year.
    select least(now(), ((y.ends_on + 1)::timestamp at time zone 'Africa/Cairo')) into strict report_until
    from public.academic_years y where y.id = r.academic_year_id;
    week_end := edra_private.parent_report_week(report_until);
    select jsonb_build_object(
      'present', count(*) filter (where c.status = 'present'), 'late', count(*) filter (where c.status = 'late'),
      'absent', count(*) filter (where c.status = 'absent'), 'excused', count(*) filter (where c.status = 'excused'),
      'rate', case when count(*) filter (where c.status in ('present', 'late', 'absent')) > 0 then
        round(count(*) filter (where c.status in ('present', 'late'))::numeric
          / count(*) filter (where c.status in ('present', 'late', 'absent')) * 100, 4) end,
      'recoveries', (select count(*) from public.counted_replacements x where x.annual_student_record_id = r.id),
      'weeks', (select jsonb_agg(jsonb_build_object('weekStart', w,
          'attended', (select count(*) from public.counted_attendance a where a.annual_student_record_id = r.id and a.mandatory
            and a.status in ('present', 'late') and edra_private.parent_report_week(a.session_started_at) = w),
          'absent', (select count(*) from public.counted_attendance a where a.annual_student_record_id = r.id and a.mandatory
            and a.status = 'absent' and edra_private.parent_report_week(a.session_started_at) = w)) order by w)
        from generate_series((week_end - 49)::timestamp, week_end::timestamp, interval '7 days') g(t), lateral (select g.t::date as w) d),
      'history', edra_private.parent_report_attendance(r.id, null, null, 5))
    into attendance
    from public.counted_attendance c where c.annual_student_record_id = r.id and c.mandatory;
  end if;

  select coalesce(jsonb_agg(e.item order by e.at desc), '[]'::jsonb) into latest from (
    select * from (
      select c.published_at as at, jsonb_build_object('kind', 'attendance', 'at', c.published_at, 'id', c.session_id,
          'title', s.schedule_title, 'date', c.session_started_at, 'status', c.status, 'mandatory', c.mandatory) as item
        from public.counted_attendance c join public.sessions s on s.id = c.session_id
        where in_person and c.annual_student_record_id = r.id and c.status <> 'unknown'
      union all
      select x.recorded_at, jsonb_build_object('kind', 'recovery', 'at', x.recorded_at, 'id', x.id, 'title', s.schedule_title,
          'date', x.original_started_at, 'units', cardinality(x.unit_ids))
        from public.counted_replacements x join public.sessions s on s.id = x.original_session_id
        where in_person and x.annual_student_record_id = r.id
      union all
      select (j->>'updatedAt')::timestamptz, jsonb_build_object('kind', 'result', 'at', j->'updatedAt', 'id', j->'id') || j
        from jsonb_array_elements(results) j
    ) a order by at desc limit 8
  ) e;

  with eligible as materialized (
    select u.id, v.document, v.published_at, edra_private.learning_state(r.id, u.id) as access,
      edra_private.content_unit_progress(u.id, r.id, v.document) as progress
    from public.content_units u join public.content_programs p on p.id = u.program_id
    join public.content_revisions v on v.unit_id = u.id and v.revision = u.published_revision
    -- The eligible scope of public.staff_student_learning, without its page limit.
    where u.academy_id = r.academy_id and p.academic_year_id = r.academic_year_id
      and u.state = 'published' and p.level_id = r.level_id and (p.track_id is null or p.track_id = r.track_id)
  )
  select jsonb_build_object('total', count(*),
    'completed', count(*) filter (where (progress->>'total')::int > 0 and (progress->>'completed')::int = (progress->>'total')::int),
    'units', coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', document->>'title', 'access', access->>'status',
      'completedItems', (progress->>'completed')::int, 'totalItems', (progress->>'total')::int) order by published_at desc, id), '[]'::jsonb))
  into learning from eligible;

  return jsonb_build_object(
    'student', jsonb_build_object('name', r.full_name, 'participation', r.participation_type),
    'academy', (select jsonb_build_object('name', a.name) from public.academies a where a.id = r.academy_id),
    'year', (select jsonb_build_object('startYear', y.start_year, 'closed', y.closed_at is not null) from public.academic_years y where y.id = r.academic_year_id),
    'latest', latest,
    'attendance', attendance,
    'results', (select coalesce(jsonb_agg(j order by (j->>'announcedAt')::timestamptz, j->>'id'), '[]'::jsonb) from jsonb_array_elements(results) j),
    'learning', learning);
end $$;

-- The record a link currently opens, or null: current link, unarchived record, open year.
create function edra_private.parent_report_record(p_token text) returns public.annual_student_records
language sql stable security definer set search_path = '' as $$
  select r.* from public.parent_report_links l
  join public.annual_student_records r on r.id = l.annual_student_record_id
    and r.academy_id = l.academy_id and r.academic_year_id = l.academic_year_id
  join public.academic_years y on y.id = r.academic_year_id
  where p_token ~ '^[A-Za-z0-9_-]{43}$' and l.token = p_token and l.closed_at is null
    and r.archived_at is null and y.closed_at is null;
$$;

create function edra_private.staff_report_record(p_academy_id uuid, p_record_id uuid) returns public.annual_student_records
language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records;
begin
  if auth.uid() is null or public.academy_role_for(p_academy_id) is null then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  select * into r from public.annual_student_records where id = p_record_id and academy_id = p_academy_id;
  if not found then raise exception using errcode = 'P0001', message = 'not_found'; end if;
  return r;
end $$;

-- Public: null for every invalid, closed or disabled link.
create function public.get_parent_report(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.annual_student_records;
begin
  r := edra_private.parent_report_record(p_token);
  if r.id is null then return null; end if;
  return edra_private.parent_report(r);
end $$;

create function public.get_parent_report_attendance(p_token text, p_before timestamptz, p_before_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records;
begin
  r := edra_private.parent_report_record(p_token);
  if r.id is null or r.participation_type <> 'in_person' then return null; end if;
  return jsonb_build_object('items', edra_private.parent_report_attendance(r.id, p_before, p_before_id, 20));
end $$;

-- Staff preview: any active staff role of the academy, including archived and closed-year records.
create function public.get_staff_parent_report(p_academy_id uuid, p_record_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  return edra_private.parent_report(edra_private.staff_report_record(p_academy_id, p_record_id));
end $$;

create function public.get_staff_parent_report_attendance(p_academy_id uuid, p_record_id uuid, p_before timestamptz, p_before_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.annual_student_records;
begin
  r := edra_private.staff_report_record(p_academy_id, p_record_id);
  if r.participation_type <> 'in_person' then return null; end if;
  return jsonb_build_object('items', edra_private.parent_report_attendance(r.id, p_before, p_before_id, 20));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Link management (Owners, Head Admins, Admins)

create function edra_private.parent_report_link_json(p_record uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('link', (select jsonb_build_object('token', l.token, 'createdAt', l.created_at)
      from public.parent_report_links l where l.annual_student_record_id = p_record and l.closed_at is null),
    'available', exists (select 1 from public.annual_student_records r join public.academic_years y on y.id = r.academic_year_id
      where r.id = p_record and r.archived_at is null and y.closed_at is null));
$$;

create function public.get_parent_report_link(p_academy_id uuid, p_record_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_academy_manager(p_academy_id) then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  if not exists (select 1 from public.annual_student_records where id = p_record_id and academy_id = p_academy_id) then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;
  return edra_private.parent_report_link_json(p_record_id);
end $$;

-- p_action: 'create' (returns the current link when one exists, so retries are safe), 'replace', 'revoke'.
create function public.change_parent_report_link(p_academy_id uuid, p_record_id uuid, p_action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.annual_student_records; current_link public.parent_report_links;
begin
  if auth.uid() is null or not public.is_academy_manager(p_academy_id) then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  if p_action is null or p_action not in ('create', 'replace', 'revoke') then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  select * into r from public.annual_student_records where id = p_record_id and academy_id = p_academy_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'not_found'; end if;
  select * into current_link from public.parent_report_links where annual_student_record_id = r.id and closed_at is null for update;

  if p_action = 'revoke' then
    if current_link.id is not null then
      update public.parent_report_links set closed_at = clock_timestamp(), closed_by = auth.uid(), closed_reason = 'revoked'
      where id = current_link.id;
    end if;
    return edra_private.parent_report_link_json(r.id);
  end if;
  if p_action = 'create' and current_link.id is not null then return edra_private.parent_report_link_json(r.id); end if;

  -- New links only for records a parent can open now.
  if r.archived_at is not null then raise exception using errcode = 'P0001', message = 'archived_record'; end if;
  perform 1 from public.academic_years where id = r.academic_year_id and closed_at is null for share;
  if not found then raise exception using errcode = 'P0001', message = 'year_unavailable'; end if;
  if current_link.id is not null then
    update public.parent_report_links set closed_at = clock_timestamp(), closed_by = auth.uid(), closed_reason = 'replaced'
    where id = current_link.id;
  end if;
  insert into public.parent_report_links (academy_id, academic_year_id, annual_student_record_id, token, created_by)
  values (r.academy_id, r.academic_year_id, r.id, edra_private.new_student_invite_token(), auth.uid());
  return edra_private.parent_report_link_json(r.id);
end $$;

revoke all on function edra_private.protect_parent_report_link(),
  edra_private.parent_report_result(text, uuid, text, numeric, numeric, timestamptz, timestamptz, integer, numeric),
  edra_private.parent_report_results(uuid), edra_private.parent_report_week(timestamptz),
  edra_private.parent_report_attendance(uuid, timestamptz, uuid, integer), edra_private.parent_report(public.annual_student_records),
  edra_private.parent_report_record(text), edra_private.staff_report_record(uuid, uuid), edra_private.parent_report_link_json(uuid)
  from public, anon, authenticated;
revoke all on function public.get_parent_report(text), public.get_parent_report_attendance(text, timestamptz, uuid),
  public.get_staff_parent_report(uuid, uuid), public.get_staff_parent_report_attendance(uuid, uuid, timestamptz, uuid),
  public.get_parent_report_link(uuid, uuid), public.change_parent_report_link(uuid, uuid, text) from public, anon;
grant execute on function public.get_parent_report(text), public.get_parent_report_attendance(text, timestamptz, uuid) to anon, authenticated;
grant execute on function public.get_staff_parent_report(uuid, uuid), public.get_staff_parent_report_attendance(uuid, uuid, timestamptz, uuid),
  public.get_parent_report_link(uuid, uuid), public.change_parent_report_link(uuid, uuid, text) to authenticated;

commit;
