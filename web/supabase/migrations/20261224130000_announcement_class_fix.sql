-- Fix linked classes: schedules no longer have starts_on/ends_on (a recurring schedule spans its academic year), so linking
-- an upcoming class and the composer's class prefill failed. Both now bound recurring occurrences by the academic year.
-- The prefill also preselects the class's own students as the audience: its group, or its grade, falling back to the
-- session roster or schedule class audience (track programs).
begin;

create or replace function edra_private.announcement_store(p_id uuid, p_input jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.announcements;
  v_title text := btrim(coalesce(p_input->>'title', ''));
  v_body text := coalesce(p_input->>'body', '');
  v_mode text := p_input->>'mode';
  v_delivery text := nullif(p_input->>'delivery', '');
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
  if char_length(v_title) not between 1 and 150 or char_length(v_body) not between 1 and 5000 or btrim(v_body) = ''
    or v_mode is null or v_mode not in ('students', 'staff')
    or (v_mode = 'students' and (v_delivery is null or v_delivery not in ('students', 'parents', 'both')))
    or jsonb_typeof(targets) <> 'array' or jsonb_array_length(targets) > 100
    or (klass is not null and jsonb_typeof(klass) not in ('object', 'null')) then
    perform edra_private.announcement_fail('validation');
  end if;
  if v_mode = 'staff' then v_delivery := null; end if;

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

  update public.announcements x set title = v_title, body = v_body, mode = v_mode,
    delivery = v_delivery, class_session_id = null, class_schedule_id = null, class_occurs_on = null, class_starts_at = null,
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
          where sc.kind = 'recurring' and sl.schedule_id = sc.id and sl.weekday = extract(isodow from occ)
          and exists (select 1 from public.academic_years y where y.id = sc.academic_year_id and occ between y.starts_on and y.ends_on)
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

create or replace function public.announcement_class_prefill(p_academy_id uuid, p_session_id uuid, p_schedule_id uuid, p_date date, p_time text)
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
      'target', case
        when se.audience = 'group' and se.group_id is not null then jsonb_build_object('kind', 'group', 'id', se.group_id,
          'label', coalesce((select g.name from public.groups g where g.id = se.group_id), se.group_name))
        when se.audience = 'level' then jsonb_build_object('kind', 'level', 'id', se.level_id,
          'label', (select gl.name from public.global_levels gl where gl.id = se.level_id))
        else jsonb_build_object('kind', 'session', 'id', se.id, 'label', title || ' · ' || to_char(se.started_at at time zone 'Africa/Cairo', 'DD Mon YYYY'))
      end,
      'class', jsonb_build_object('sessionId', se.id),
      'linked', jsonb_build_object('title', title, 'startsAt', se.started_at, 'endsAt', coalesce(se.ended_at, se.auto_end_at), 'sessionId', se.id,
        'scheduleId', null, 'occursOn', null, 'available', true));
  end if;
  if p_schedule_id is null or p_date is null or p_time is null or p_time !~ '^([01]\d|2[0-3]):[0-5]\d$' then return null; end if;
  select * into sc from public.schedules s where s.id = p_schedule_id and s.academy_id = p_academy_id and s.academic_year_id = open_year and s.archived_at is null;
  if not found then return null; end if;
  select o.starts_at, o.ends_at into slot_start, slot_end from (
    select sl.starts_at, sl.ends_at from public.schedule_slots sl
      where sc.kind = 'recurring' and sl.schedule_id = sc.id and sl.weekday = extract(isodow from p_date)
      and exists (select 1 from public.academic_years y where y.id = sc.academic_year_id and p_date between y.starts_on and y.ends_on)
    union all
    select ss.starts_at, ss.ends_at from public.schedule_sessions ss where sc.kind = 'one_off' and ss.schedule_id = sc.id and ss.occurs_on = p_date
  ) o where o.starts_at = p_time::time;
  if slot_start is null then return null; end if;
  title := coalesce((select n.name from public.schedule_occurrence_names n where n.schedule_id = sc.id and n.occurs_on = p_date), sc.title);
  return jsonb_build_object(
    'target', case
      when sc.audience = 'group' then jsonb_build_object('kind', 'group', 'id', sc.group_id, 'label', (select g.name from public.groups g where g.id = sc.group_id))
      when sc.audience = 'level' then jsonb_build_object('kind', 'level', 'id', sc.level_id, 'label', (select gl.name from public.global_levels gl where gl.id = sc.level_id))
      else jsonb_build_object('kind', 'class', 'id', sc.id, 'label', sc.title)
    end,
    'class', jsonb_build_object('scheduleId', sc.id, 'date', p_date, 'startsAt', to_char(slot_start, 'HH24:MI')),
    'linked', jsonb_build_object('title', title, 'startsAt', (p_date + slot_start) at time zone 'Africa/Cairo',
      'endsAt', (p_date + slot_end) at time zone 'Africa/Cairo', 'sessionId', null, 'scheduleId', sc.id, 'occursOn', p_date, 'available', true));
end $$;

commit;
