-- Search hits name private chats after the other person and say who wrote each message.
-- A private chat's stored title is internal, so it is never a title match.
create or replace function public.search_concerns(p_academy_id uuid, p_query text, p_limit integer default 20)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare lim integer := least(greatest(coalesce(p_limit, 20), 1), 50); pattern text;
begin
  if p_query is null or char_length(btrim(p_query)) not between 2 and 100 then perform edra_private.concern_fail('validation'); end if;
  pattern := '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return coalesce((select jsonb_agg(hit order by happened desc, kind, id) from (
    (select jsonb_build_object('concernId', c.id, 'academyId', c.academy_id, 'title', c.title, 'status', c.status, 'direct', false,
        'peerName', null, 'messageId', null, 'seq', null, 'body', null, 'authorId', null, 'authorName', null,
        'createdAt', c.updated_at, 'media', null) as hit,
        c.updated_at as happened, 0 as kind, c.id as id
      from edra_private.my_concerns(p_academy_id) mine join public.concerns c on c.id = mine.concern_id
      where c.direct_key is null and c.title ilike pattern order by c.updated_at desc limit lim)
    union all
    (select jsonb_build_object('concernId', c.id, 'academyId', c.academy_id, 'title', c.title, 'status', c.status,
        'direct', c.direct_key is not null,
        'peerName', case when c.direct_key is not null then (select pr.full_name from public.concern_participants p
          join public.profiles pr on pr.id = p.user_id where p.concern_id = c.id and p.user_id <> auth.uid() limit 1) end,
        'messageId', m.id, 'seq', m.seq, 'body', m.body, 'authorId', m.author_id,
        'authorName', (select full_name from public.profiles where id = m.author_id),
        'createdAt', m.created_at, 'media', edra_private.concern_media_summary(m.id)), m.created_at, 1, m.id
      from edra_private.my_concerns(p_academy_id) mine
      join public.concerns c on c.id = mine.concern_id
      join public.concern_messages m on m.concern_id = c.id
      where m.deleted_at is null and (m.body ilike pattern or exists (select 1 from public.concern_attachments a
        where a.message_id = m.id and a.state = 'bound' and a.name ilike pattern))
      order by m.created_at desc limit lim)
    order by happened desc limit lim) hits), '[]'::jsonb);
end $$;
