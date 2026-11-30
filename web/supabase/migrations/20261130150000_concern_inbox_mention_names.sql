-- The inbox preview names the people its last message mentions, so the list can mark them.
do $$
declare
  def text := pg_get_functiondef('public.concern_inbox(uuid,text,integer,timestamptz,uuid)'::regprocedure);
  anchor text := '''readerCount'', (select count(*)';
begin
  if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 then raise exception 'concern_inbox changed shape'; end if;
  execute replace(def, anchor, '''mentionNames'', (select coalesce(jsonb_agg(coalesce(nullif(btrim(pr.display_name), ''''), pr.full_name)), ''[]''::jsonb)
                from public.profiles pr where pr.id = any(l.mentions)),
              ' || anchor);
end $$;
