-- Message bodies store mentions as `<@user id>` so a rename shows everywhere. The app renders tokens
-- from the people beside them (messages, inbox); plain-text reads (search, notifications) get `@Name`.
create function edra_private.concern_mention_text(p_body text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare person record;
begin
  for person in select pr.id, coalesce(nullif(btrim(pr.display_name), ''), pr.full_name) as name
    from public.profiles pr
    where pr.id in (select m[1]::uuid from regexp_matches(coalesce(p_body, ''), '<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>', 'g') m) loop
    p_body := replace(p_body, '<@' || person.id || '>', '@' || coalesce(person.name, 'Staff'));
  end loop;
  return regexp_replace(p_body, '<@[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}>', '@Staff', 'g');
end $$;
revoke all on function edra_private.concern_mention_text(text) from public, anon, authenticated;

do $$
declare
  inbox text := pg_get_functiondef('public.concern_inbox(uuid,text,integer,timestamptz,uuid)'::regprocedure);
  search text := pg_get_functiondef('public.search_concerns(uuid,text,integer)'::regprocedure);
  note text := pg_get_functiondef('edra_private.notification_json(public.notifications)'::regprocedure);
  names text := '''mentionNames'', (select coalesce(jsonb_agg(coalesce(nullif(btrim(pr.display_name), ''''), pr.full_name)), ''[]''::jsonb)';
begin
  if position(names in inbox) = 0 then raise exception 'concern_inbox changed shape'; end if;
  if position('''body'', m.body' in search) = 0 or position('m.body ilike pattern' in search) = 0 then raise exception 'search_concerns changed shape'; end if;
  if position('left(m.body, 280)' in note) = 0 then raise exception 'notification_json changed shape'; end if;
  execute replace(inbox, names, '''mentions'', (select coalesce(jsonb_agg(jsonb_build_object(''userId'', pr.id, ''name'', coalesce(nullif(btrim(pr.display_name), ''''), pr.full_name))), ''[]''::jsonb)');
  execute replace(replace(search, '''body'', m.body', '''body'', edra_private.concern_mention_text(m.body)'),
    'm.body ilike pattern', 'edra_private.concern_mention_text(m.body) ilike pattern');
  execute replace(note, 'left(m.body, 280)', 'left(edra_private.concern_mention_text(m.body), 280)');
end $$;

-- Earlier messages wrote `@Name`; turn each recorded mention's current name into its token.
do $$
declare person record;
begin
  for person in select m.id as message_id, pr.id as user_id, coalesce(nullif(btrim(pr.display_name), ''), pr.full_name) as name
    from public.concern_messages m cross join unnest(m.mentions) mentioned(user_id)
    join public.profiles pr on pr.id = mentioned.user_id
    where m.body is not null
    order by char_length(coalesce(nullif(btrim(pr.display_name), ''), pr.full_name)) desc loop
    update public.concern_messages set body = replace(body, '@' || person.name, '<@' || person.user_id || '>')
      where id = person.message_id and person.name is not null and position('@' || person.name in body) > 0
        and char_length(replace(body, '@' || person.name, '<@' || person.user_id || '>')) <= 4000;
  end loop;
end $$;
