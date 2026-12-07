-- Replacement attendance (docs/product/domains/sessions-and-attendance.md#replacement-attendance).
--
-- An explicit, immutable official record that a student recovered missed material from a finalized
-- mandatory absence by attending another session. Staff record it from the replacement session's
-- attendance workflow, after both attendance events are finalized:
--   * the original entry is a finalized Absent of an expected student in a mandatory session;
--   * the replacement entry is a finalized Present or Late;
--   * the covered units were taught in both sessions, so the replacement's own finalized attendance
--     already issued their explanation access through the existing attendance effect.
-- Neither attendance event changes and the mandatory attendance rate is unaffected. A generic
-- check-in or optional attendance never implies recovery.
--
-- public.counted_replacements is the projection every consumer reads: a replacement counts while
-- both sessions are unarchived and their current official values still qualify (attendance
-- corrections and archival therefore hide it without rewriting history; restoration shows it again).

begin;

create table public.attendance_replacements (
  id uuid primary key default gen_random_uuid(),
  academy_id uuid not null,
  academic_year_id uuid not null,
  annual_student_record_id uuid not null,
  original_session_id uuid not null,
  replacement_session_id uuid not null,
  unit_ids uuid[] not null check (cardinality(unit_ids) between 1 and 50),
  recorded_by uuid not null references public.profiles (id),
  recorded_by_name text,
  recorded_at timestamptz not null default clock_timestamp(),
  idempotency_key uuid not null,
  fingerprint text not null,
  constraint attendance_replacements_distinct check (original_session_id <> replacement_session_id),
  -- shortcut: one recovery per missed session; partial recoveries across several sessions would need
  -- a per-unit table if the owner asks for it.
  constraint attendance_replacements_once unique (annual_student_record_id, original_session_id),
  constraint attendance_replacements_request unique (recorded_by, idempotency_key),
  foreign key (original_session_id, annual_student_record_id)
    references public.session_roster_entries (session_id, annual_student_record_id),
  foreign key (replacement_session_id, annual_student_record_id)
    references public.session_roster_entries (session_id, annual_student_record_id),
  foreign key (academy_id, academic_year_id, annual_student_record_id)
    references public.annual_student_records (academy_id, academic_year_id, id)
);
create index attendance_replacements_replacement_idx on public.attendance_replacements (replacement_session_id);

create function edra_private.reject_replacement_change() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception using errcode = 'P0001', message = 'validation', hint = 'Replacement records are immutable.'; end $$;
create trigger attendance_replacements_history before update or delete on public.attendance_replacements
for each row execute function edra_private.reject_replacement_change();

alter table public.attendance_replacements enable row level security;
revoke all on public.attendance_replacements from public, anon, authenticated;
grant select on public.attendance_replacements to authenticated;
create policy attendance_replacements_staff on public.attendance_replacements for select to authenticated
  using (public.is_academy_member(academy_id));

create view public.counted_replacements with (security_invoker = true) as
  select r.*, o.session_started_at as original_started_at, n.session_started_at as replacement_started_at,
    n.status as replacement_status
  from public.attendance_replacements r
  join public.counted_attendance o on o.session_id = r.original_session_id
    and o.annual_student_record_id = r.annual_student_record_id and o.status = 'absent'
  join public.counted_attendance n on n.session_id = r.replacement_session_id
    and n.annual_student_record_id = r.annual_student_record_id and n.status in ('present', 'late');
revoke all on public.counted_replacements from public, anon, authenticated;
grant select on public.counted_replacements to authenticated;

-- Units both sessions taught, with the original session's titles.
create function edra_private.replaceable_units(p_original uuid, p_replacement uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', o.unit_id, 'title', o.title) order by o.position), '[]'::jsonb)
  from public.session_taught_content o
  where o.session_id = p_original
    and exists (select 1 from public.session_taught_content n where n.session_id = p_replacement and n.unit_id = o.unit_id);
$$;

create function edra_private.replacement_json(r public.attendance_replacements) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'recordId', r.annual_student_record_id, 'studentName', a.full_name,
    'originalSessionId', r.original_session_id, 'originalTitle', s.schedule_title, 'originalStartedAt', s.started_at,
    'replacementSessionId', r.replacement_session_id, 'recordedAt', r.recorded_at, 'recordedByName', r.recorded_by_name,
    'units', coalesce((select jsonb_agg(jsonb_build_object('id', i.unit_id, 'title', i.title) order by i.position)
      from public.session_taught_content i where i.session_id = r.original_session_id and i.unit_id = any (r.unit_ids)), '[]'::jsonb),
    'counted', exists (select 1 from public.counted_replacements c where c.id = r.id))
  from public.annual_student_records a, public.sessions s
  where a.id = r.annual_student_record_id and s.id = r.original_session_id;
$$;

-- Staff: the student's finalized, unrecovered mandatory absences this session can replace.
create function public.list_replacement_candidates(p_academy_id uuid, p_session_id uuid, p_record_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare target public.sessions;
begin
  if auth.uid() is null or public.academy_role_for(p_academy_id) is null then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  select * into target from public.sessions where id = p_session_id and academy_id = p_academy_id;
  if not found then raise exception using errcode = 'P0001', message = 'not_found'; end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(jsonb_build_object('sessionId', c.session_id,
      'title', s.schedule_title, 'startedAt', s.started_at,
      'units', edra_private.replaceable_units(c.session_id, target.id)) order by s.started_at desc, s.id)
    from public.counted_attendance c join public.sessions s on s.id = c.session_id
    where c.annual_student_record_id = p_record_id and c.academy_id = p_academy_id
      and c.academic_year_id = target.academic_year_id and c.session_id <> target.id
      and c.status = 'absent' and c.mandatory and c.origin = 'expected'
      and not exists (select 1 from public.attendance_replacements r
        where r.annual_student_record_id = p_record_id and r.original_session_id = c.session_id)), '[]'::jsonb));
end $$;

-- Staff: recoveries recorded from this session.
create function public.list_session_replacements(p_academy_id uuid, p_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.academy_role_for(p_academy_id) is null then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(edra_private.replacement_json(r) order by r.recorded_at desc, r.id)
    from public.attendance_replacements r
    where r.academy_id = p_academy_id and r.replacement_session_id = p_session_id), '[]'::jsonb));
end $$;

create function public.record_attendance_replacement(
  p_academy_id uuid, p_session_id uuid, p_record_id uuid, p_original_session_id uuid, p_unit_ids uuid[], p_idempotency_key uuid
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target public.sessions; original public.sessions; student public.annual_student_records;
  units uuid[]; print text; existing public.attendance_replacements; created public.attendance_replacements;
begin
  if p_record_id is null or p_original_session_id is null or p_idempotency_key is null or p_unit_ids is null then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  select array_agg(distinct u order by u) into units from unnest(p_unit_ids) u where u is not null;
  if coalesce(cardinality(units), 0) not between 1 and 50 then raise exception using errcode = 'P0001', message = 'validation'; end if;
  print := md5(concat_ws('|', p_academy_id, p_session_id, p_record_id, p_original_session_id, array_to_string(units, ',')));

  -- Authorizes the caller and takes the replacement session first, the attendance lock order.
  target := public.lock_attendance_session(p_academy_id, p_session_id);
  select * into existing from public.attendance_replacements where recorded_by = auth.uid() and idempotency_key = p_idempotency_key;
  if found then
    if existing.fingerprint <> print then raise exception using errcode = 'P0001', message = 'idempotency_conflict'; end if;
    return jsonb_build_object('outcome', 'recorded', 'replacement', edra_private.replacement_json(existing));
  end if;
  if target.archived_at is not null then raise exception using errcode = 'P0001', message = 'session_archived'; end if;
  perform public.require_open_attendance_year(target);

  select * into original from public.sessions
  where id = p_original_session_id and academy_id = p_academy_id and academic_year_id = target.academic_year_id
  for share;
  if not found or original.id = target.id then raise exception using errcode = 'P0001', message = 'not_found'; end if;
  if original.archived_at is not null then raise exception using errcode = 'P0001', message = 'session_archived'; end if;

  select * into student from public.annual_student_records where id = p_record_id and academy_id = p_academy_id for share;
  if not found then raise exception using errcode = 'P0001', message = 'student_not_found'; end if;
  if student.archived_at is not null then raise exception using errcode = 'P0001', message = 'student_archived'; end if;

  if not exists (select 1 from public.attendance_records a where a.session_id = target.id
      and a.annual_student_record_id = p_record_id and a.published_status in ('present', 'late')) then
    raise exception using errcode = 'P0001', message = 'replacement_not_finalized';
  end if;
  if not original.mandatory or not exists (select 1 from public.attendance_records a
      join public.session_roster_entries e on e.session_id = a.session_id and e.annual_student_record_id = a.annual_student_record_id
      where a.session_id = original.id and a.annual_student_record_id = p_record_id
        and a.published_status = 'absent' and e.origin = 'expected') then
    raise exception using errcode = 'P0001', message = 'original_not_absent';
  end if;
  if exists (select 1 from unnest(units) u where not exists (select 1 from public.session_taught_content o
      join public.session_taught_content n on n.unit_id = o.unit_id and n.session_id = target.id
      where o.session_id = original.id and o.unit_id = u)) then
    raise exception using errcode = 'P0001', message = 'units_not_covered';
  end if;
  if exists (select 1 from public.attendance_replacements where annual_student_record_id = p_record_id
      and original_session_id = original.id) then
    raise exception using errcode = 'P0001', message = 'already_recovered';
  end if;

  insert into public.attendance_replacements (academy_id, academic_year_id, annual_student_record_id, original_session_id,
    replacement_session_id, unit_ids, recorded_by, recorded_by_name, idempotency_key, fingerprint)
  values (p_academy_id, target.academic_year_id, p_record_id, original.id, target.id, units, auth.uid(),
    (select full_name from public.profiles where id = auth.uid()), p_idempotency_key, print)
  returning * into created;
  return jsonb_build_object('outcome', 'recorded', 'replacement', edra_private.replacement_json(created));
end $$;

revoke all on function edra_private.reject_replacement_change(), edra_private.replaceable_units(uuid, uuid),
  edra_private.replacement_json(public.attendance_replacements) from public, anon, authenticated;
revoke all on function public.list_replacement_candidates(uuid, uuid, uuid), public.list_session_replacements(uuid, uuid),
  public.record_attendance_replacement(uuid, uuid, uuid, uuid, uuid[], uuid) from public, anon;
grant execute on function public.list_replacement_candidates(uuid, uuid, uuid), public.list_session_replacements(uuid, uuid),
  public.record_attendance_replacement(uuid, uuid, uuid, uuid, uuid[], uuid) to authenticated;

commit;
