-- Staff unit access list: a caller-chosen page size and a filter by the access status shown in the list.
--
-- * p_record_limit sets the page size (1-50, default 25 as before).
-- * p_statuses keeps only students whose shown status is one of these; empty keeps all. The shown status is
--   'suspended', then 'not_connected', then the access state ('locked', 'active', 'expired', 'revoked').
-- * Existing calls keep working: both parameters are optional.
begin;

drop function public.get_content_access_workspace(uuid,uuid,text,integer);
create function public.get_content_access_workspace(p_academy_id uuid,p_unit_id uuid,p_search text default '',p_record_offset integer default 0,
  p_record_limit integer default 25,p_statuses text[] default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare u public.content_units; scope public.content_programs; closed boolean; doc jsonb; records jsonb; more_records boolean;
begin
  perform edra_private.learning_actor(p_academy_id);
  if char_length(coalesce(p_search,''))>100 or p_record_offset is null or p_record_offset not between 0 and 100000
    or p_record_limit is null or p_record_limit not between 1 and 50
    or p_statuses is null or cardinality(p_statuses)>6
    or not p_statuses <@ array['locked','active','expired','revoked','not_connected','suspended'] then raise exception 'validation'; end if;
  select * into u from public.content_units where id=p_unit_id and academy_id=p_academy_id;
  if not found then raise exception 'content_unavailable'; end if;
  select * into strict scope from public.content_programs where id=u.program_id;
  select closed_at is not null into closed from public.academic_years where id=scope.academic_year_id;
  select document into doc from public.content_revisions where unit_id=u.id and revision=u.published_revision;
  with cohort as (
    select r.id,r.full_name,r.student_phone,profile.user_id is not null as connected,
      edra_private.student_access_suspended(r,profile) as suspended,
      edra_private.learning_state(r.id,p_unit_id) as access
    from public.annual_student_records r join public.academy_student_profiles profile on profile.id=r.academy_student_profile_id
    where r.academy_id=p_academy_id and r.academic_year_id=scope.academic_year_id
      and r.level_id=scope.level_id and (scope.track_id is null or r.track_id=scope.track_id)
      and (coalesce(p_search,'')='' or position(lower(btrim(p_search)) in lower(r.full_name))>0 or position(btrim(p_search) in r.student_phone)>0)
  ), matching as (
    select * from cohort
    where cardinality(p_statuses)=0
      or (case when suspended then 'suspended' when not connected then 'not_connected' else access->>'status' end)=any(p_statuses)
    order by lower(full_name),id limit p_record_limit+1 offset p_record_offset
  ), page as (select * from matching order by lower(full_name),id limit p_record_limit)
  select coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',full_name,'phone',student_phone,'connected',connected,'suspended',suspended,
    'access',access) order by lower(full_name),id) from page),'[]'::jsonb),(select count(*)>p_record_limit from matching) into records,more_records;
  return jsonb_build_object('records',records,'recordsHasMore',more_records,
    'publishedRevision',u.published_revision,'defaultDays',coalesce((doc->>'accessDays')::integer,7),'canIssue',u.state='published' and not closed,
    'manager',public.academy_role_for(p_academy_id) in ('owner','head_admin','admin'));
end $$;

revoke all on function public.get_content_access_workspace(uuid,uuid,text,integer,integer,text[]) from public,anon;
grant execute on function public.get_content_access_workspace(uuid,uuid,text,integer,integer,text[]) to authenticated;

commit;
