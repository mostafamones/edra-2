begin;

-- Allow an authorized manager or author to remove an already-withdrawn announcement from Sent.
-- Automatic five-minute purge remains the normal cleanup path.
create or replace function public.delete_announcement(p_academy_id uuid, p_id uuid, p_expected_version integer) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.announcements := edra_private.announcement_lock_managed(p_academy_id, p_id, p_expected_version);
begin
  if a.state not in ('draft', 'scheduled', 'failed', 'withdrawn') then perform edra_private.announcement_fail('invalid_state'); end if;
  if a.state = 'withdrawn' then
    perform set_config('edra.announcement_purge', a.id::text, true);
    delete from public.announcement_reactions where announcement_id = p_id;
    delete from public.announcement_recipients where announcement_id = p_id;
    delete from public.announcement_revisions where announcement_id = p_id;
  end if;
  delete from public.announcement_targets where announcement_id = p_id;
  delete from public.announcement_records where announcement_id = p_id;
  delete from public.announcements where id = p_id;
  perform set_config('edra.announcement_purge', '', true);
end $$;
revoke all on function public.delete_announcement(uuid, uuid, integer) from public, anon;
grant execute on function public.delete_announcement(uuid, uuid, integer) to authenticated, service_role;

create or replace function edra_private.announcement_staff_json(a public.announcements, p_user uuid, p_role public.academy_role) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', a.id, 'state', a.state, 'mode', a.mode, 'delivery', a.delivery, 'title', a.title, 'body', a.body, 'version', a.version,
    'revision', a.revision,
    'author', jsonb_build_object('id', a.author_id, 'name', edra_private.announcement_person(a.author_id),
      'avatarPath', (select p.avatar_path from public.profiles p where p.id = a.author_id)),
    'createdAt', a.created_at, 'updatedAt', a.updated_at, 'scheduledFor', a.scheduled_for, 'publishedAt', a.published_at,
    'editedAt', a.edited_at, 'editedBy', case when a.edited_by is not null then edra_private.announcement_person(a.edited_by) end,
    'withdrawnAt', a.withdrawn_at, 'withdrawnBy', case when a.withdrawn_by is not null then edra_private.announcement_person(a.withdrawn_by) end,
    'failure', a.failure, 'failedAt', a.failed_at,
    'targets', edra_private.announcement_targets_json(a.id),
    'records', edra_private.announcement_records_json(a),
    'publishOn', case when a.publish_on_id is not null then jsonb_build_object('kind', a.publish_on_kind, 'id', a.publish_on_id) end,
    'manages', manages,
    'recipients', case when a.state in ('published', 'withdrawn') then jsonb_build_object(
      'students', a.student_count, 'parents', a.parent_count, 'staff', a.staff_count,
      'read', case when manages or a.mode = 'staff' then (select jsonb_build_object(
        'students', count(*) filter (where r.kind = 'student' and r.read_at is not null),
        'parents', count(*) filter (where r.kind = 'parent' and r.read_at is not null),
        'staff', count(*) filter (where r.kind = 'staff' and r.read_at is not null))
        from public.announcement_recipients r where r.announcement_id = a.id) end) end,
    'received', exists (select 1 from public.announcement_recipients r where r.announcement_id = a.id and r.kind = 'staff' and r.recipient_key = p_user),
    'canSeeReactors', edra_private.announcement_sees_reactors(a, p_user, p_role),
    'revisions', case when manages then coalesce((select jsonb_agg(jsonb_build_object('revision', v.revision, 'title', v.title, 'body', v.body,
      'replacedAt', v.replaced_at, 'replacedBy', edra_private.announcement_person(v.replaced_by)) order by v.revision desc)
      from public.announcement_revisions v where v.announcement_id = a.id), '[]'::jsonb) else '[]'::jsonb end,
    'actions', jsonb_build_object(
      'edit', manages and a.state in ('draft', 'scheduled', 'failed'),
      'delete', manages and a.state in ('draft', 'scheduled', 'failed', 'withdrawn'),
      'cancelSchedule', manages and a.state in ('scheduled', 'failed'),
      'correct', manages and a.state = 'published',
      'withdraw', manages and a.state = 'published',
      'react', a.state = 'published' and a.mode = 'staff'
        and exists (select 1 from public.announcement_recipients r where r.announcement_id = a.id and r.kind = 'staff' and r.recipient_key = p_user))
  ) || edra_private.announcement_reactions_json(a.id, 'staff', p_user)
  from (select (edra_private.announcement_is_manager(p_role) or a.author_id = p_user) as manages) m;
$$;


-- Only purge expired withdrawals. Publication stays with the Cloudflare Worker.
create function edra_private.purge_expired_announcements() returns void
language plpgsql set search_path = '' as $$
declare gone uuid;
begin
  for gone in select a.id from public.announcements a
    where a.state = 'withdrawn' and a.withdrawn_at <= now() - interval '5 minutes'
    order by a.withdrawn_at, a.id limit 200 for update skip locked
  loop
    perform set_config('edra.announcement_purge', gone::text, true);
    delete from public.announcement_reactions where announcement_id = gone;
    delete from public.announcement_recipients where announcement_id = gone;
    delete from public.announcement_revisions where announcement_id = gone;
    delete from public.announcement_targets where announcement_id = gone;
    delete from public.announcement_records where announcement_id = gone;
    delete from public.announcements where id = gone;
  end loop;
  perform set_config('edra.announcement_purge', '', true);
end $$;
revoke all on function edra_private.purge_expired_announcements() from public, anon, authenticated, service_role;
select cron.schedule('edra-announcement-purge', '* * * * *', 'select edra_private.purge_expired_announcements()');
commit;
