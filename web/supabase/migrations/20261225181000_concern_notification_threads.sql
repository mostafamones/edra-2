-- Concern notifications as one entry per conversation.
--
-- * Direct messages never notify "added you": a direct conversation has no membership to announce. Their
--   first message notifies like any later one, so the recipient sees who wrote and what.
-- * notification_inbox returns only the latest visible notification of each concern (keyset-paged by that
--   latest row), with `direct` and, for direct messages, the other participant's name as the title.
--   Existing "added" rows of direct conversations are hidden.
-- * notification_unread counts concerns with unread notifications, matching the entries shown.
-- * mark_notifications_read marks the given notifications and every earlier one of the same concerns, so
--   reading an entry clears its whole conversation.
-- No table, policy or data changes.
begin;

create or replace function edra_private.concern_event_notifications() returns trigger
language plpgsql security definer set search_path = '' as $$
declare mentioned uuid[]; message_seq bigint; direct boolean;
begin
  direct := (select c.direct_key is not null from public.concerns c where c.id = new.concern_id);
  if new.kind = 'participant_added' and new.subject_id is distinct from new.actor_id and not direct then
    insert into public.notifications (academy_id, recipient_id, event_id, kind, concern_id, actor_id)
      select new.academy_id, r, new.id, 'concern_added', new.concern_id, new.actor_id
      from edra_private.concern_recipients(new.academy_id, new.concern_id) r where r = new.subject_id;
  elsif new.kind in ('settled', 'reopened') then
    insert into public.notifications (academy_id, recipient_id, event_id, kind, concern_id, actor_id)
      select new.academy_id, r, new.id, 'concern_' || new.kind, new.concern_id, new.actor_id
      from edra_private.concern_recipients(new.academy_id, new.concern_id) r where r <> new.actor_id;
  elsif new.kind = 'message_sent' then
    message_seq := (new.detail->>'seq')::bigint;
    mentioned := array(select jsonb_array_elements_text(coalesce(new.detail->'mentions', '[]'::jsonb))::uuid);
    insert into public.notifications (academy_id, recipient_id, event_id, kind, concern_id, message_id, seq, actor_id)
      select new.academy_id, r, new.id,
        case when r = any(mentioned) then 'concern_mention' else 'concern_message' end,
        new.concern_id, new.subject_id, message_seq, new.actor_id
      from edra_private.concern_recipients(new.academy_id, new.concern_id) r
      join public.concern_participants p on p.concern_id = new.concern_id and p.user_id = r
      where r <> new.actor_id and (r = any(mentioned) or ((message_seq > 1 or direct) and not p.muted));
  else
    return null;
  end if;
  insert into public.notification_deliveries (notification_id, subscription_id)
    select n.id, s.id from public.notifications n
    join public.push_subscriptions s on s.user_id = n.recipient_id
    where n.event_id = new.id;
  return null;
end $$;

create or replace function edra_private.notification_json(n public.notifications)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', n.id, 'kind', n.kind, 'academyId', n.academy_id, 'concernId', n.concern_id,
    'concernTitle', case when c.direct_key is null then c.title else coalesce((select pr.full_name from public.concern_participants p
      join public.profiles pr on pr.id = p.user_id where p.concern_id = c.id and p.user_id <> n.recipient_id order by p.user_id limit 1), c.title) end,
    'direct', c.direct_key is not null,
    'messageId', n.message_id, 'actorName', (select full_name from public.profiles where id = n.actor_id),
    'createdAt', n.created_at, 'readAt', n.read_at,
    'body', case when m.deleted_at is null then left(m.body, 280) end,
    'media', case when m.id is not null and m.deleted_at is null then edra_private.concern_media_summary(m.id) end,
    'deleted', coalesce(m.deleted_at is not null, false))
  from public.concerns c
  left join public.concern_messages m on m.id = n.message_id
  where c.id = n.concern_id;
$$;

-- The caller's visible notifications in one academy: current access, without "added" rows of direct conversations.
create function edra_private.visible_notifications(p_academy_id uuid)
returns setof public.notifications language sql stable security definer set search_path = '' as $$
  select n.* from public.notifications n
  join public.concerns c on c.id = n.concern_id
  where n.recipient_id = auth.uid() and n.academy_id = p_academy_id
    and not (n.kind = 'concern_added' and c.direct_key is not null)
    and public.concern_has_access(n.academy_id, n.concern_id);
$$;

create or replace function public.notification_inbox(p_academy_id uuid, p_before timestamptz default null,
  p_before_id uuid default null, p_limit integer default 20)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare lim integer := least(greatest(coalesce(p_limit, 20), 1), 50); ids uuid[];
begin
  if auth.uid() is null or not public.is_academy_member(p_academy_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  ids := array(select l.id from (
      select distinct on (v.concern_id) v.id, v.created_at from edra_private.visible_notifications(p_academy_id) v
      order by v.concern_id, v.created_at desc, v.id desc) l
    where p_before is null or (l.created_at, l.id) < (p_before, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
    order by l.created_at desc, l.id desc limit lim + 1);
  return jsonb_build_object('items', coalesce((select jsonb_agg(edra_private.notification_json(n) order by n.created_at desc, n.id desc)
      from public.notifications n where n.id = any(ids[1:lim])), '[]'::jsonb),
    'hasMore', cardinality(ids) > lim);
end $$;

create or replace function public.notification_unread(p_academy_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_academy_member(p_academy_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object('count', (select count(distinct v.concern_id) from edra_private.visible_notifications(p_academy_id) v where v.read_at is null));
end $$;

-- Marks the caller's notifications read: the given ids with every earlier one of their concerns, or all in the academy when null.
create or replace function public.mark_notifications_read(p_academy_id uuid, p_ids uuid[] default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare changed integer;
begin
  if auth.uid() is null or not public.is_academy_member(p_academy_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  if cardinality(p_ids) > 100 then perform edra_private.concern_fail('validation'); end if;
  update public.notifications n set read_at = clock_timestamp()
    where n.recipient_id = auth.uid() and n.academy_id = p_academy_id and n.read_at is null
      and (p_ids is null or exists (select 1 from public.notifications g
        where g.id = any(p_ids) and g.recipient_id = auth.uid() and g.academy_id = p_academy_id
          and g.concern_id = n.concern_id and (n.created_at, n.id) <= (g.created_at, g.id)));
  get diagnostics changed = row_count;
  return jsonb_build_object('marked', changed);
end $$;

revoke all on function edra_private.concern_event_notifications(), edra_private.notification_json(public.notifications),
  edra_private.visible_notifications(uuid) from public, anon, authenticated;
revoke all on function public.notification_inbox(uuid, timestamptz, uuid, integer), public.notification_unread(uuid),
  public.mark_notifications_read(uuid, uuid[]) from public, anon;
grant execute on function public.notification_inbox(uuid, timestamptz, uuid, integer), public.notification_unread(uuid),
  public.mark_notifications_read(uuid, uuid[]) to authenticated;

commit;
