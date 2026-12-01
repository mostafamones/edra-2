-- Add direct chat name matches without changing message/mention search behavior.
do $migration$
declare
  definition text := pg_get_functiondef('public.search_concerns(uuid,text,integer)'::regprocedure);
  previous text := $previous$    (select jsonb_build_object('concernId', c.id, 'academyId', c.academy_id, 'title', c.title, 'status', c.status, 'direct', false,
        'peerName', null, 'messageId', null, 'seq', null, 'body', null, 'authorId', null, 'authorName', null,
        'createdAt', c.updated_at, 'media', null) as hit,
        c.updated_at as happened, 0 as kind, c.id as id
      from edra_private.my_concerns(p_academy_id) mine join public.concerns c on c.id = mine.concern_id
      where c.direct_key is null and c.title ilike pattern order by c.updated_at desc limit lim)
$previous$;
  replacement text := $replacement$    (select jsonb_build_object('concernId', c.id, 'academyId', c.academy_id, 'title', c.title, 'status', c.status, 'direct', c.direct_key is not null,
        'peerName', peer.name, 'messageId', null, 'seq', null, 'body', null, 'authorId', null, 'authorName', null,
        'createdAt', c.updated_at, 'media', null) as hit,
        c.updated_at as happened, 0 as kind, c.id as id
      from edra_private.my_concerns(p_academy_id) mine join public.concerns c on c.id = mine.concern_id
      left join lateral (select coalesce(nullif(btrim(pr.display_name), ''), pr.full_name) as name
        from public.concern_participants p join public.profiles pr on pr.id = p.user_id
        where p.concern_id = c.id and p.user_id <> auth.uid() limit 1) peer on c.direct_key is not null
      where (c.direct_key is null and c.title ilike pattern)
        or (c.direct_key is not null and peer.name ilike pattern) order by c.updated_at desc limit lim)
$replacement$;
begin
  if position(previous in definition) = 0 then raise exception 'search_concerns changed shape'; end if;
  execute replace(definition, previous, replacement);
end $migration$;
