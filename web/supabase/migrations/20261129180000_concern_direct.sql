-- Private one-to-one chats between staff. Any active member can start one with another; each pair
-- has at most one. Only the pair can ever be participants (no recovery, no additions or removals),
-- and the chat cannot be renamed or settled.
alter table public.concerns add column direct_key text;
create unique index concerns_one_direct_pair on public.concerns(academy_id, direct_key) where direct_key is not null;

create function edra_private.guard_direct_concern() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status <> 'ongoing' or new.title <> old.title or new.direct_key is distinct from old.direct_key then
    perform edra_private.concern_fail('not_permitted');
  end if;
  return new;
end $$;
create trigger concerns_direct_guard before update on public.concerns
  for each row when (old.direct_key is not null) execute function edra_private.guard_direct_concern();

create function edra_private.guard_direct_participant() returns trigger
language plpgsql security definer set search_path = '' as $$
declare pair text;
begin
  select direct_key into pair from public.concerns where id = new.concern_id;
  if pair is not null and (new.removed_at is not null or position(new.user_id::text in pair) = 0) then
    perform edra_private.concern_fail('not_permitted');
  end if;
  return new;
end $$;
create trigger concern_participants_direct_guard before insert or update on public.concern_participants
  for each row execute function edra_private.guard_direct_participant();

/** Sends to the pair's chat, creating it with this first message when it does not exist yet. */
create function public.start_direct_concern(p_academy_id uuid, p_concern_id uuid, p_message_id uuid,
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
    select * into item from public.concerns where academy_id = p_academy_id and direct_key = pair;
    if item.id is null then perform edra_private.concern_fail('conflict'); end if;
    -- An existing chat: an ordinary (idempotent) send.
    return jsonb_build_object('concernId', item.id, 'message',
      public.send_concern_message(p_academy_id, item.id, p_message_id, p_body, null, p_mentions, '{}'::uuid[]));
  end if;
  insert into public.concern_participants (academy_id, concern_id, user_id, membership_created_at, added_by)
    select p_academy_id, p_concern_id, m.user_id, m.created_at, actor from public.academy_memberships m
    where m.academy_id = p_academy_id and m.user_id in (actor, p_user_id);
  insert into public.concern_events (academy_id, concern_id, actor_id, kind, detail)
    values (p_academy_id, p_concern_id, actor, 'created', jsonb_build_object('direct', true));
  insert into public.concern_events (academy_id, concern_id, actor_id, kind, subject_id)
    select p_academy_id, p_concern_id, actor, 'participant_added', p.user_id
    from public.concern_participants p where p.concern_id = p_concern_id order by p.user_id;
  return jsonb_build_object('concernId', p_concern_id, 'message',
    edra_private.post_concern_message(item, p_message_id, p_body, null, p_mentions));
end $$;
revoke all on function public.start_direct_concern(uuid, uuid, uuid, uuid, text, uuid[]) from public, anon;
grant execute on function public.start_direct_concern(uuid, uuid, uuid, uuid, text, uuid[]) to authenticated;
revoke all on function edra_private.guard_direct_concern(), edra_private.guard_direct_participant() from public, anon, authenticated;

-- Detail and inbox say which chats are direct; nobody manages one.
do $$
declare def text := pg_get_functiondef('public.concern_detail(uuid,uuid)'::regprocedure);
begin
  if position('''canManage'', public.is_academy_manager(p_academy_id) and not c.staff_room,' in def) = 0 then
    raise exception 'concern_detail changed shape';
  end if;
  execute replace(def, '''canManage'', public.is_academy_manager(p_academy_id) and not c.staff_room,',
    '''canManage'', public.is_academy_manager(p_academy_id) and not c.staff_room and c.direct_key is null, ''direct'', c.direct_key is not null,');
end $$;

-- Inbox filters: 'group' is ongoing shared chats (the staff room included), 'direct' is private chats.
do $$
declare def text := pg_get_functiondef('public.concern_inbox(uuid,text,integer,timestamptz,uuid)'::regprocedure);
begin
  if position('p_status not in (''ongoing'', ''settled'')' in def) = 0 or position('(p_status is null or c.status = p_status)' in def) = 0
    or position('''pinned'', (r.c).staff_room,' in def) = 0 then
    raise exception 'concern_inbox changed shape';
  end if;
  def := replace(def, 'p_status not in (''ongoing'', ''settled'')', 'p_status not in (''ongoing'', ''settled'', ''group'', ''direct'')');
  def := replace(def, '(p_status is null or c.status = p_status)', '(p_status is null or c.status = p_status
        or (p_status = ''group'' and c.status = ''ongoing'' and c.direct_key is null)
        or (p_status = ''direct'' and c.direct_key is not null))');
  def := replace(def, '''pinned'', (r.c).staff_room,', '''pinned'', (r.c).staff_room, ''direct'', (r.c).direct_key is not null,');
  execute def;
end $$;
