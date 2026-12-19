begin;
-- Retain the original observation and its idempotency key across retries.
alter table edra_private.academic_notes add column deleted_at timestamptz;

create function public.delete_academic_note(p_academy_id uuid, p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform edra_private.announcement_caller(p_academy_id);
  update edra_private.academic_notes
     set deleted_at = coalesce(deleted_at, clock_timestamp())
   where academy_id = p_academy_id and id = p_id and author_id = auth.uid();
  return found;
end $$;
revoke all on function public.delete_academic_note(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_academic_note(uuid, uuid) to authenticated;

create or replace function edra_private.shared_notes(p_student uuid,p_parent boolean,p_offset int)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'author',n.author_name,'created',n.created_at,'body',n.body,
    'records',coalesce((select jsonb_agg(r-'id') from jsonb_array_elements(n.records) r),'[]'::jsonb))
    order by n.created_at desc,n.id desc),'[]'::jsonb)
  from (select * from edra_private.academic_notes where student_id=p_student and deleted_at is null
    and case when p_parent then parent_visible else student_visible end
    order by created_at desc,id desc limit 10 offset p_offset) n;
$$;

create or replace function public.staff_academic_notes(p_academy_id uuid,p_kind text,p_id uuid,p_offset int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform edra_private.announcement_caller(p_academy_id);
  if p_kind='preview' then
    if not exists(select 1 from public.annual_student_records where academy_id=p_academy_id and id=p_id) then return null; end if;
    return edra_private.shared_notes(p_id,true,p_offset);
  end if;
  if p_kind not in ('student','session','exam','assignment','content_lesson') then raise exception 'invalid_subject'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'author',n.author_name,'canDelete',n.author_id=auth.uid(),
    'authorAvatarPath',(select p.avatar_path from public.profiles p where p.id=n.author_id),'created',n.created_at,'body',n.body,
    'student',n.student_visible,'parent',n.parent_visible,'subject',coalesce(s.full_name,'Whole class'),
    'records',coalesce((select jsonb_agg(edra_private.concern_record_json(n.academy_id,r->>'kind',(r->>'id')::uuid))
      from jsonb_array_elements(n.records) r),'[]'::jsonb)) order by n.created_at desc,n.id desc),'[]'::jsonb)
  from (select * from edra_private.academic_notes where academy_id=p_academy_id and deleted_at is null and
    ((p_kind='student' and student_id=p_id) or (p_kind='session' and session_id=p_id)
      or records @> jsonb_build_array(jsonb_build_object('kind',p_kind,'id',p_id)))
    order by created_at desc,id desc limit 10 offset p_offset) n
    left join public.annual_student_records s on s.id=n.student_id);
end $$;

commit;
