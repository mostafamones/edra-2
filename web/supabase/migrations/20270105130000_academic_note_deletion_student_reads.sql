-- Keep author-deleted academic notes out of student and parent reads added after the deletion migration.
--
-- 20270103120000_student_academic_notes replaced edra_private.shared_notes without the `deleted_at is null`
-- filter from 20261225140000_delete_own_academic_note and added student functions that only check
-- `student_retracted_at`. A deletion now also retracts the note from students (every student list, count,
-- search and deep link already honours retraction; opening one reports it withdrawn), notes deleted earlier are
-- retracted the same way, and shared_notes regains the deletion filter for parent reports. The original
-- observation stays retained. Non-destructive: one function replacement, one redefinition and a backfill of
-- student_retracted_at for already-deleted notes only.
begin;

create or replace function public.delete_academic_note(p_academy_id uuid, p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform edra_private.announcement_caller(p_academy_id);
  update edra_private.academic_notes
     set deleted_at = coalesce(deleted_at, clock_timestamp()),
         student_retracted_at = coalesce(student_retracted_at, deleted_at, clock_timestamp())
   where academy_id = p_academy_id and id = p_id and author_id = auth.uid();
  return found;
end $$;
revoke all on function public.delete_academic_note(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_academic_note(uuid, uuid) to authenticated;

update edra_private.academic_notes
   set student_retracted_at = deleted_at
 where deleted_at is not null and student_retracted_at is null;

create or replace function edra_private.shared_notes(p_student uuid, p_parent boolean, p_offset int)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', n.id,
    'author', n.author_name,
    'created', n.created_at,
    'body', case when p_parent then n.body else coalesce(n.student_shared_body, n.body) end,
    'records', coalesce((
      select jsonb_agg(r - 'id')
      from jsonb_array_elements(case when p_parent then n.records else coalesce(n.student_shared_records, n.records) end) r
    ), '[]'::jsonb)
  ) order by n.created_at desc, n.id desc), '[]'::jsonb)
  from (
    select *
    from edra_private.academic_notes
    where student_id = p_student
      and deleted_at is null
      and case
        when p_parent then parent_visible
        else student_visible and student_retracted_at is null
      end
    order by created_at desc, id desc
    limit 10 offset p_offset
  ) n;
$$;
revoke all on function edra_private.shared_notes(uuid, boolean, int) from public, anon, authenticated;

commit;
