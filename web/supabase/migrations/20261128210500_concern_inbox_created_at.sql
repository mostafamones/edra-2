-- Inbox rows carry the concern's creation time so the panel can mark recently created threads as new.
do $$
declare def text := pg_get_functiondef('public.concern_inbox(uuid,text,integer,timestamptz,uuid)'::regprocedure);
begin
  if position('''updatedAt'', (r.c).updated_at,' in def) = 0 then raise exception 'concern_inbox changed shape'; end if;
  execute replace(def, '''updatedAt'', (r.c).updated_at,', '''updatedAt'', (r.c).updated_at, ''createdAt'', (r.c).created_at,');
end $$;
