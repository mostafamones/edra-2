-- Every academy has one staff room: a concern that all staff belong to, pinned at the top of the inbox.
-- Staff join it automatically (including later hires and rejoined members) and see its full history.
-- It cannot be settled, renamed or have participants removed; the membership guard still ends access
-- for suspended or removed staff.
alter table public.concerns add column staff_room boolean not null default false;
create unique index concerns_one_staff_room on public.concerns(academy_id) where staff_room;

create function edra_private.join_staff_room(p_academy_id uuid, p_user_id uuid, p_membership_created_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare room uuid; founder uuid;
begin
  select created_by into founder from public.academies where id = p_academy_id;
  insert into public.concerns (id, academy_id, title, created_by, staff_room)
    values (gen_random_uuid(), p_academy_id, 'Staff', founder, true)
    on conflict (academy_id) where staff_room do nothing;
  select id into room from public.concerns where academy_id = p_academy_id and staff_room;
  insert into public.concern_participants (academy_id, concern_id, user_id, membership_created_at, added_by)
    values (p_academy_id, room, p_user_id, p_membership_created_at, founder)
    on conflict (concern_id, user_id) do update set membership_created_at = excluded.membership_created_at,
      added_at = clock_timestamp(), removed_at = null, removed_by = null
    where public.concern_participants.membership_created_at is distinct from excluded.membership_created_at
      or public.concern_participants.removed_at is not null;
end $$;

create function edra_private.staff_room_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform edra_private.join_staff_room(new.academy_id, new.user_id, new.created_at);
  return null;
end $$;
create trigger academy_memberships_staff_room after insert on public.academy_memberships
  for each row execute function edra_private.staff_room_membership();

create function edra_private.guard_staff_room() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.staff_room and (new.status <> 'ongoing' or new.title <> old.title or not new.staff_room) then
    perform edra_private.concern_fail('not_permitted');
  end if;
  return new;
end $$;
create trigger concerns_staff_room_guard before update on public.concerns
  for each row when (old.staff_room) execute function edra_private.guard_staff_room();

create function edra_private.guard_staff_room_participant() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.removed_at is not null and exists (select 1 from public.concerns where id = new.concern_id and staff_room) then
    perform edra_private.concern_fail('not_permitted');
  end if;
  return new;
end $$;
create trigger concern_participants_staff_room_guard before update of removed_at on public.concern_participants
  for each row when (new.removed_at is not null) execute function edra_private.guard_staff_room_participant();

revoke all on function edra_private.join_staff_room(uuid, uuid, timestamptz), edra_private.staff_room_membership(),
  edra_private.guard_staff_room(), edra_private.guard_staff_room_participant() from public, anon, authenticated;

-- Existing academies and staff.
select edra_private.join_staff_room(m.academy_id, m.user_id, m.created_at) from public.academy_memberships m;

-- Nobody manages the staff room: hides settle, rename and participant controls.
do $$
declare def text := pg_get_functiondef('public.concern_detail(uuid,uuid)'::regprocedure);
begin
  if position('''canManage'', public.is_academy_manager(p_academy_id),' in def) = 0 then
    raise exception 'concern_detail changed shape';
  end if;
  execute replace(def, '''canManage'', public.is_academy_manager(p_academy_id),',
    '''canManage'', public.is_academy_manager(p_academy_id) and not c.staff_room,');
end $$;

-- The staff room leads the first Ongoing page and never appears on later pages, so cursors stay stable.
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
        and (p_before_updated_at is null or (not c.staff_room and (c.updated_at, c.id) < (p_before_updated_at, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))))
      order by c.staff_room desc, c.updated_at desc, c.id desc limit lim + 1)
    select jsonb_build_object('hasMore', (select count(*) from picked) > lim, 'concerns', coalesce((
      select jsonb_agg(jsonb_build_object('id', (r.c).id, 'title', (r.c).title, 'status', (r.c).status,
          'updatedAt', (r.c).updated_at, 'muted', r.muted, 'lastReadSeq', r.last_read_seq, 'pinned', (r.c).staff_room,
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
        order by (r.c).staff_room desc, (r.c).updated_at desc, (r.c).id desc)
      from (select * from picked order by (c).staff_room desc, (c).updated_at desc, (c).id desc limit lim) r), '[]'::jsonb)));
end $$;
