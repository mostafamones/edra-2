-- Include the current private avatar path in staff note projections so the web client can
-- resolve a short-lived signed URL for the note author.
create or replace function public.staff_academic_notes(p_academy_id uuid,p_kind text,p_id uuid,p_offset int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform edra_private.announcement_caller(p_academy_id);
  if p_kind='preview' then
    if not exists(select 1 from public.annual_student_records where academy_id=p_academy_id and id=p_id) then return null; end if;
    return edra_private.shared_notes(p_id,true,p_offset);
  end if;
  if p_kind not in ('student','session','exam','assignment','content_lesson') then raise exception 'invalid_subject'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'author',n.author_name,'authorAvatarPath',(select p.avatar_path from public.profiles p where p.id=n.author_id),'created',n.created_at,'body',n.body,
    'student',n.student_visible,'parent',n.parent_visible,'subject',coalesce(s.full_name,'Whole class'),
    'records',coalesce((select jsonb_agg(edra_private.concern_record_json(n.academy_id,r->>'kind',(r->>'id')::uuid))
      from jsonb_array_elements(n.records) r),'[]'::jsonb)) order by n.created_at desc,n.id desc),'[]'::jsonb)
  from (select * from edra_private.academic_notes where academy_id=p_academy_id and
    ((p_kind='student' and student_id=p_id) or (p_kind='session' and session_id=p_id)
      or records @> jsonb_build_array(jsonb_build_object('kind',p_kind,'id',p_id)))
    order by created_at desc,id desc limit 10 offset p_offset) n
    left join public.annual_student_records s on s.id=n.student_id);
end $$;

revoke all on function public.staff_academic_notes(uuid,text,uuid,int) from public,anon,authenticated;
grant execute on function public.staff_academic_notes(uuid,text,uuid,int) to authenticated;
