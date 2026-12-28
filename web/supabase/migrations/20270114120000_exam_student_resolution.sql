-- Exam student-code resolution for the staff companion's scan and typed-code entry (read-only).
--
-- public.resolve_exam_student identifies one student of an exam's roster (the eligible audience plus
-- anyone with exam work, as public.list_exam_students lists them) from a student code and answers the
-- same {student, detail} document as public.get_exam_student. It writes nothing. Code checks follow
-- edra_private.resolve_assignment_code. Errors use SQLSTATE P0001 with the code as the message:
-- forbidden, not_found, validation, student_codes_disabled, student_code_not_found,
-- student_code_ambiguous, student_code_retired, not_eligible.

create or replace function public.resolve_exam_student(p_academy_id uuid, p_exam_id uuid, p_code text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  target public.exams%rowtype;
  normalized text := public.normalize_student_code(p_code);
  codes_on boolean;
  holders integer;
  code_row public.student_code_assignments%rowtype;
  holder public.annual_student_records%rowtype;
  student jsonb;
begin
  if auth.uid() is null or p_academy_id is null or not public.is_academy_member(p_academy_id) then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  select z.* into target from public.exams z where z.id = p_exam_id and z.academy_id = p_academy_id;
  if not found then raise exception using errcode = 'P0001', message = 'not_found'; end if;
  if normalized is null then raise exception using errcode = 'P0001', message = 'validation'; end if;

  select s.enabled into codes_on from public.student_code_settings s where s.academy_id = p_academy_id;
  if not coalesce(codes_on, false) then raise exception using errcode = 'P0001', message = 'student_codes_disabled'; end if;

  select count(distinct a.academy_student_profile_id) into holders from public.student_code_assignments a
  where a.academy_id = p_academy_id and a.code = normalized;
  if holders = 0 then raise exception using errcode = 'P0001', message = 'student_code_not_found'; end if;
  if holders > 1 then raise exception using errcode = 'P0001', message = 'student_code_ambiguous'; end if;

  select a.* into code_row from public.student_code_assignments a
  where a.academy_id = p_academy_id and a.code = normalized and a.retired_at is null;
  if not found then raise exception using errcode = 'P0001', message = 'student_code_retired'; end if;

  select r.* into holder from public.annual_student_records r
  where r.id = code_row.annual_student_record_id and r.academy_id = p_academy_id;
  if holder.id is null or holder.level_id <> code_row.level_id or holder.academic_year_id <> code_row.academic_year_id then
    raise exception using errcode = 'P0001', message = 'student_code_retired';
  end if;

  perform edra_private.settle_exam_if_due(p_exam_id);
  if holder.academic_year_id <> target.academic_year_id
    or not (
      exists (select 1 from edra_private.exam_audience_records(p_exam_id) r where r = holder.id)
      or exists (select 1 from public.exam_work w where w.exam_id = p_exam_id and w.annual_student_record_id = holder.id)
    ) then
    raise exception using errcode = 'P0001', message = 'not_eligible';
  end if;
  student := edra_private.exam_student_row(p_exam_id, holder.id);
  if student is null then raise exception using errcode = 'P0001', message = 'not_eligible'; end if;
  return jsonb_build_object('student', student, 'detail', edra_private.exam_student_detail(p_exam_id, holder.id));
end;
$$;

revoke all on function public.resolve_exam_student(uuid, uuid, text) from public, anon;
grant execute on function public.resolve_exam_student(uuid, uuid, text) to authenticated;
