-- One active reaction per participant per message, as for announcements: reacting with another emoji replaces the
-- participant's previous reaction on that message; reacting again with the same emoji stays idempotent. Existing
-- rows are left as they are and collapse to one the next time that participant reacts.
create or replace function public.set_concern_reaction(p_academy_id uuid, p_concern_id uuid, p_message_id uuid,
  p_emoji text, p_on boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare msg public.concern_messages; changed integer := 0; replaced integer := 0;
begin
  perform edra_private.require_concern(p_academy_id, p_concern_id, true);
  select * into msg from public.concern_messages where concern_id = p_concern_id and id = p_message_id;
  if not found then perform edra_private.concern_fail('message_not_found'); end if;
  if msg.deleted_at is not null then perform edra_private.concern_fail('message_deleted'); end if;
  if p_emoji is null or p_on is null or char_length(p_emoji) not between 1 and 16 or p_emoji ~ '[[:space:][:cntrl:]]' then
    perform edra_private.concern_fail('validation');
  end if;
  if p_on then
    delete from public.concern_reactions where message_id = msg.id and user_id = auth.uid() and emoji <> p_emoji;
    get diagnostics replaced = row_count;
    insert into public.concern_reactions (message_id, user_id, emoji) values (msg.id, auth.uid(), p_emoji)
      on conflict do nothing;
  else
    delete from public.concern_reactions where message_id = msg.id and user_id = auth.uid() and emoji = p_emoji;
  end if;
  get diagnostics changed = row_count;
  if changed + replaced > 0 then
    update public.concern_messages set revision = nextval('public.concern_revision_seq') where id = msg.id returning * into msg;
  end if;
  return edra_private.concern_message_json(msg);
end $$;
