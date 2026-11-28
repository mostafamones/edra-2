-- Inbox avatars never show the viewer: up to two other participants, the latest messengers first.
create index concern_messages_author_idx on public.concern_messages(concern_id, author_id, seq desc) where deleted_at is null;

do $$
declare
  def text := pg_get_functiondef('public.concern_inbox(uuid,text,integer,timestamptz,uuid)'::regprocedure);
  old text := 'where p.concern_id = (r.c).id and p.removed_at is null
              order by (p.user_id = auth.uid()), p.user_id limit 2) x';
begin
  if position(old in def) = 0 then raise exception 'concern_inbox changed shape'; end if;
  execute replace(def, old, 'where p.concern_id = (r.c).id and p.removed_at is null and p.user_id <> auth.uid()
              order by (select max(m.seq) from public.concern_messages m where m.concern_id = p.concern_id
                and m.author_id = p.user_id and m.deleted_at is null) desc nulls last, p.user_id limit 2) x');
end $$;
