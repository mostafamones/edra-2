-- Adds the voice note's length (`seconds`) to the media summary used by quotes, the inbox and search,
-- so previews can read "Voice note 0:42". Null when the message carries no voice note.
create or replace function edra_private.concern_media_summary(p_message_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when count(*) > 0 then jsonb_build_object('count', count(*), 'voice', bool_or(a.kind = 'voice'),
      'seconds', max(a.duration_seconds) filter (where a.kind = 'voice')) end
  from public.concern_attachments a join public.concern_messages m on m.id = a.message_id
  where a.message_id = p_message_id and a.state = 'bound' and m.deleted_at is null;
$$;
