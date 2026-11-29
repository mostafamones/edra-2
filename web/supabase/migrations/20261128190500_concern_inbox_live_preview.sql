-- Deleted messages do not appear in inbox previews. Fall back to the latest live message.
create or replace function public.concern_inbox(p_academy_id uuid, p_status text default null, p_limit integer default 50,
  p_before_updated_at timestamptz default null, p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare lim integer := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  if p_status is not null and p_status not in ('ongoing', 'settled') then perform edra_private.concern_fail('validation'); end if;
  return (with picked as (
      select c, mine.last_read_seq, mine.muted
      from edra_private.my_concerns(p_academy_id) mine
      join public.concerns c on c.id = mine.concern_id
      where (p_status is null or c.status = p_status)
        and (p_before_updated_at is null or (c.updated_at, c.id) < (p_before_updated_at, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
      order by c.updated_at desc, c.id desc limit lim + 1)
    select jsonb_build_object('hasMore', (select count(*) from picked) > lim, 'concerns', coalesce((
      select jsonb_agg(jsonb_build_object('id', (r.c).id, 'title', (r.c).title, 'status', (r.c).status,
          'updatedAt', (r.c).updated_at, 'muted', r.muted, 'lastReadSeq', r.last_read_seq,
          'participants', (select coalesce(jsonb_agg(jsonb_build_object('userId', x.user_id,
              'name', x.name, 'avatarPath', x.avatar_path) order by x.user_id), '[]'::jsonb)
            from (select p.user_id, coalesce(nullif(btrim(pr.display_name), ''), pr.full_name) as name, pr.avatar_path
              from public.concern_participants p join public.profiles pr on pr.id = p.user_id
              where p.concern_id = (r.c).id and p.removed_at is null
              order by (p.user_id = auth.uid()), p.user_id limit 2) x),
          'unread', (select count(*) from public.concern_messages m where m.concern_id = (r.c).id
            and m.seq > r.last_read_seq and m.author_id <> auth.uid() and m.deleted_at is null),
          'unreadMentions', (select count(*) from public.concern_messages m where m.concern_id = (r.c).id
            and m.seq > r.last_read_seq and m.deleted_at is null and auth.uid() = any(m.mentions)),
          'last', (select jsonb_build_object('seq', l.seq, 'authorId', l.author_id,
              'authorName', (select coalesce(nullif(btrim(display_name), ''), full_name) from public.profiles where id = l.author_id),
              'authorAvatarPath', (select avatar_path from public.profiles where id = l.author_id),
              'body', l.body, 'deleted', l.deleted_at is not null, 'createdAt', l.created_at,
              'media', edra_private.concern_media_summary(l.id),
              'replyToName', case when l.deleted_at is null then (select coalesce(nullif(btrim(pr.display_name), ''), pr.full_name) from public.concern_messages rm
                  join public.profiles pr on pr.id = rm.author_id
                  where rm.concern_id = l.concern_id and rm.id = l.reply_to_id and rm.deleted_at is null) end,
              'readerCount', (select count(*) from public.concern_participants p
                  where p.concern_id = l.concern_id and p.removed_at is null and p.last_read_seq >= l.seq
                    and p.user_id not in (auth.uid(), l.author_id)),
              'readers', (select coalesce(jsonb_agg(jsonb_build_object('userId', x.user_id, 'name', x.full_name,
                    'avatarPath', x.avatar_path) order by x.read_at desc nulls last), '[]'::jsonb)
                from (select p.user_id, coalesce(nullif(btrim(pr.display_name), ''), pr.full_name) as full_name, pr.avatar_path, p.read_at
                  from public.concern_participants p join public.profiles pr on pr.id = p.user_id
                  where p.concern_id = l.concern_id and p.removed_at is null and p.last_read_seq >= l.seq
                    and p.user_id not in (auth.uid(), l.author_id)
                  order by p.read_at desc nulls last limit 3) x))
            from public.concern_messages l where l.concern_id = (r.c).id and l.deleted_at is null order by l.seq desc limit 1))
        order by (r.c).updated_at desc, (r.c).id desc)
      from (select * from picked order by (c).updated_at desc, (c).id desc limit lim) r), '[]'::jsonb)));
end $$;
