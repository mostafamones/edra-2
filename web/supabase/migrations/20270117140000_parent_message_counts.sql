-- Parent updates page summary: how many parent messages were sent, failed or are still waiting in the last 7 days.
-- Managers only, like the message log's diagnostics. Stopped messages (archived sessions, removed links) are not counted.

create function public.parent_message_counts(p_academy_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
begin
  if auth.uid() is null or not public.is_academy_manager(p_academy_id) then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  select jsonb_build_object(
    'sent', count(*) filter (where m.status in ('accepted', 'sent', 'delivered', 'read')),
    'failed', count(*) filter (where m.status = 'failed'),
    'waiting', count(*) filter (where m.status in ('queued', 'sending', 'uncertain')))
  into result
  from public.parent_messages m
  where m.academy_id = p_academy_id and m.created_at >= clock_timestamp() - interval '7 days';
  return result;
end;
$$;

revoke all on function public.parent_message_counts(uuid) from public, anon;
grant execute on function public.parent_message_counts(uuid) to authenticated;
