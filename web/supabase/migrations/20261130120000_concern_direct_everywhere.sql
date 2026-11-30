-- A pair of staff has one private chat, whichever academies they share. It lives in the academy it
-- was started in; starting it again from another shared academy sends into that same chat.
drop index public.concerns_one_direct_pair;
create unique index concerns_one_direct_pair on public.concerns(direct_key) where direct_key is not null;

create or replace function public.start_direct_concern(p_academy_id uuid, p_concern_id uuid, p_message_id uuid,
  p_user_id uuid, p_body text, p_mentions uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); pair text; item public.concerns;
begin
  if actor is null or not public.is_academy_member(p_academy_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_concern_id is null or p_message_id is null or p_user_id is null or p_user_id = actor then
    perform edra_private.concern_fail('validation');
  end if;
  perform edra_private.check_concern_body(p_body);
  if not exists (select 1 from public.academy_memberships m where m.academy_id = p_academy_id and m.user_id = p_user_id and m.suspended_at is null) then
    perform edra_private.concern_fail('invalid_participant');
  end if;
  pair := least(actor::text, p_user_id::text) || ':' || greatest(actor::text, p_user_id::text);
  -- A racing start for the same pair waits on the unique index, then sends into the chat it made.
  insert into public.concerns (id, academy_id, title, created_by, direct_key)
    values (p_concern_id, p_academy_id, 'Direct message', actor, pair)
    on conflict do nothing returning * into item;
  if item.id is null then
    select * into item from public.concerns where direct_key = pair;
    if item.id is null then perform edra_private.concern_fail('conflict'); end if;
    -- An existing chat, possibly in another shared academy: an ordinary (idempotent) send there.
    -- shortcut: fails if the sender has left the chat's academy, even when the pair still shares another; move the chat then.
    return jsonb_build_object('concernId', item.id, 'academyId', item.academy_id, 'message',
      public.send_concern_message(item.academy_id, item.id, p_message_id, p_body, null, p_mentions, '{}'::uuid[]));
  end if;
  insert into public.concern_participants (academy_id, concern_id, user_id, membership_created_at, added_by)
    select p_academy_id, p_concern_id, m.user_id, m.created_at, actor from public.academy_memberships m
    where m.academy_id = p_academy_id and m.user_id in (actor, p_user_id);
  insert into public.concern_events (academy_id, concern_id, actor_id, kind, detail)
    values (p_academy_id, p_concern_id, actor, 'created', jsonb_build_object('direct', true));
  insert into public.concern_events (academy_id, concern_id, actor_id, kind, subject_id)
    select p_academy_id, p_concern_id, actor, 'participant_added', p.user_id
    from public.concern_participants p where p.concern_id = p_concern_id order by p.user_id;
  return jsonb_build_object('concernId', p_concern_id, 'academyId', p_academy_id, 'message',
    edra_private.post_concern_message(item, p_message_id, p_body, null, p_mentions));
end $$;
