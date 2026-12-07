begin;

-- Converted quizzes keep their archived definitions. Their labels are counted on the exams.
create or replace function public.delete_label(p_academy_id uuid, p_label_id uuid, p_confirmed boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uses integer;
begin
  perform edra_private.require_label_role(p_academy_id, true);
  if p_label_id is null or p_confirmed is null then
    raise exception using errcode = 'P0001', message = 'validation';
  end if;
  perform 1 from public.labels where id = p_label_id and academy_id = p_academy_id for update;
  if not found then return jsonb_build_object('status', 'deleted', 'uses', 0); end if;
  uses := (select count(*) from public.assignment_labels where label_id = p_label_id)
    + (select count(*) from public.exam_labels where label_id = p_label_id)
    + (select count(*) from public.quiz_labels ql where ql.label_id = p_label_id
        and not exists (select 1 from edra_private.quiz_exam_conversions c where c.quiz_id = ql.quiz_id))
    + (select count(*) from public.content_unit_labels where label_id = p_label_id)
    + (select count(*) from public.annual_student_record_labels where label_id = p_label_id)
    + (select count(*) from public.question_bank_question_labels where label_id = p_label_id);
  if uses > 0 and not p_confirmed then return jsonb_build_object('status', 'confirm', 'uses', uses); end if;
  delete from public.labels where id = p_label_id and academy_id = p_academy_id;
  return jsonb_build_object('status', 'deleted', 'uses', uses);
end;
$$;

-- Permit the label foreign key to cascade after its parent is deleted. Direct writes
-- to the archived quiz associations and all other retired tables remain fenced.
create or replace function edra_private.reject_quiz_write()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_relid = 'public.quiz_labels'::regclass and tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    if not exists (select 1 from public.labels where id = old.label_id) then
      return old;
    end if;
  end if;
  raise exception using errcode = 'P0001', message = 'quiz_retired';
end;
$$;

commit;
