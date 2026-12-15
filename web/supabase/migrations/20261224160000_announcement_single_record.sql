-- Announcements take at most one attached record. No stored announcement has more than one (checked on the configured
-- dev project before applying); the constraint keeps it that way and the store refuses more.
begin;

alter table public.announcement_records add constraint announcement_records_single check (position = 0);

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
    or jsonb_typeof(refs) <> 'array' or jsonb_array_length(refs) > 1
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

commit;
