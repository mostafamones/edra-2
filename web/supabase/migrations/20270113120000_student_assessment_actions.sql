-- Staff student assessment history: what needs the instructor's action, counted across the whole year, and the
-- versions a one-row announcement sends.
--
-- `p_limit` sizes a page (the web keeps 24; the companion asks for a smaller first page). Each item adds `action`
-- ('mark' for submitted work not fully marked, 'announce' for a complete unannounced result or a pending correction,
-- otherwise null), `version` (the assignment recipient / exam work version the publication commands expect) and,
-- for exams, `scoringRevision`. The first page (offset 0) also carries `counts` and `needsAction` (every item that
-- needs action this year, marking first, newest first), so the companion's Needs action section and counts are
-- complete without paging through the whole history. Later pages describe only their own rows.
drop function public.staff_student_assessments(uuid,uuid,integer);
create function public.staff_student_assessments(p_academy_id uuid,p_record_id uuid,p_offset integer default 0,p_limit integer default 24)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r public.annual_student_records; result jsonb;
begin
  if auth.uid() is null or public.academy_role_for(p_academy_id) is null then raise exception 'forbidden'; end if;
  if p_offset is null or p_offset<0 or p_offset>100000 or p_limit is null or p_limit<1 or p_limit>50 then raise exception 'validation'; end if;
  select * into r from public.annual_student_records where id=p_record_id and academy_id=p_academy_id;
  if not found then raise exception 'not_found'; end if;
  with candidates as (
    select a.id,a.title,'assignment'::text as kind,a.created_at,a.max_score::text as maximum,null::integer as scoring_revision
    from public.assignments a join public.assignment_recipients x on x.assignment_id=a.id
    where a.academy_id=p_academy_id and a.academic_year_id=r.academic_year_id and x.annual_student_record_id=r.id
    union all
    select q.id,q.title,'quiz',q.created_at,null,null from public.quizzes q join public.quiz_work w on w.quiz_id=q.id
    where q.academy_id=p_academy_id and q.academic_year_id=r.academic_year_id and w.annual_student_record_id=r.id
    union all
    select q.id,q.title,'exam',q.created_at,null,q.scoring_revision from public.exams q join public.exam_work w on w.exam_id=q.id
    where q.academy_id=p_academy_id and q.academic_year_id=r.academic_year_id and w.annual_student_record_id=r.id
  ), page as (select id from candidates order by created_at desc,id limit p_limit offset p_offset),
  -- The first page describes every candidate (for counts and Needs action); later pages only their own rows.
  described as (
    select c.*,case kind when 'assignment' then (select item from edra_private.assignment_recipient_rows(c.id,r.id))
      when 'quiz' then edra_private.quiz_student_row(c.id,r.id) else edra_private.exam_student_row(c.id,r.id) end as item
    from candidates c where p_offset=0 or c.id in (select id from page)
  ), shaped as (
    select d.id,d.created_at,jsonb_build_object(
      'id',d.id,'title',d.title,'kind',d.kind,'publication',d.item->'publication',
      'publicationState',d.item->>'publication_state',
      'complete',case when d.kind='assignment' then d.item->>'marking'='complete' else coalesce((d.item#>>'{result,complete}')::boolean,false) end,
      'score',case when d.kind='assignment' then d.item->>'total' else d.item#>>'{result,total}' end,
      'maximum',case when d.kind='assignment' then d.maximum else d.item#>>'{result,max_score}' end,
      'work',case when d.kind='assignment' then d.item->>'work_status' when d.item->'submission'<>'null'::jsonb then 'submitted' else 'in_progress' end,
      'version',(d.item->>'version')::integer,
      'scoringRevision',d.scoring_revision
    ) as row from described d
  ), acted as (
    select s.id,s.created_at,s.row,case
      when s.row->>'publicationState'='pending_correction' then 'announce'
      when s.row->>'publicationState'='published' then null
      when (s.row->>'complete')::boolean then 'announce'
      when s.row->>'work' in ('submitted','late') then 'mark'
    end as action from shaped s
  )
  select jsonb_build_object(
    'total',(select count(*) from candidates),
    'counts',case when p_offset=0 then jsonb_build_object(
      'mark',(select count(*) from acted where action='mark'),
      'announce',(select count(*) from acted where action='announce'),
      'announced',(select count(*) from acted where row->>'publicationState'='published')) end,
    'needsAction',case when p_offset=0 then coalesce((select jsonb_agg(row||jsonb_build_object('action',action)
      order by case action when 'mark' then 0 else 1 end,created_at desc,id) from acted where action is not null),'[]'::jsonb) end,
    'items',coalesce((select jsonb_agg(a.row||jsonb_build_object('action',a.action) order by a.created_at desc,a.id)
      from acted a where a.id in (select id from page)),'[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke all on function public.staff_student_assessments(uuid,uuid,integer,integer) from public,anon;
grant execute on function public.staff_student_assessments(uuid,uuid,integer,integer) to authenticated;
