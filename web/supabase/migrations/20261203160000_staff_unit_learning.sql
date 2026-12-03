-- Unit-wide progress for staff: every student ever unlocked for the unit, measured against the live publication.
create function public.staff_unit_learning(p_academy_id uuid,p_unit_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare doc jsonb; result jsonb;
begin
  if auth.uid() is null or public.academy_role_for(p_academy_id) is null then raise exception 'forbidden'; end if;
  select v.document into doc from public.content_units u
    join public.content_revisions v on v.unit_id=u.id and v.revision=u.published_revision
    where u.id=p_unit_id and u.academy_id=p_academy_id;
  if doc is null then return jsonb_build_object('unlocked',0,'completed',0,'averageCompleted',null,'total',0); end if;
  with progress as (
    select edra_private.content_unit_progress(p_unit_id,a.annual_record_id,doc) as p
    from public.content_access_accounts a
    where a.academy_id=p_academy_id and a.unit_id=p_unit_id and a.current_grant_id is not null
  )
  select jsonb_build_object('unlocked',count(*),
    'completed',count(*) filter (where (p->>'total')::int>0 and (p->>'completed')::int=(p->>'total')::int),
    'averageCompleted',round(avg((p->>'completed')::numeric),1),
    'total',coalesce(max((p->>'total')::int),0)) into result from progress;
  return result;
end $$;
revoke all on function public.staff_unit_learning(uuid,uuid) from public,anon;
grant execute on function public.staff_unit_learning(uuid,uuid) to authenticated;
