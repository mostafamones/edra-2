-- A null academy reads the caller's concerns across every academy they are an active member of;
-- inbox rows and search hits name their academy so each chat opens in its own academy.
create or replace function edra_private.my_concerns(p_academy_id uuid)
returns table(concern_id uuid, last_read_seq bigint, muted boolean)
language sql stable security definer set search_path = '' as $$
  select p.concern_id, p.last_read_seq, p.muted
  from public.concern_participants p
  join public.academy_memberships m on m.academy_id = p.academy_id and m.user_id = p.user_id
  where (p_academy_id is null or p.academy_id = p_academy_id) and public.is_academy_member(p.academy_id)
    and p.user_id = auth.uid() and p.removed_at is null
    and m.suspended_at is null and m.created_at = p.membership_created_at;
$$;
revoke all on function edra_private.my_concerns(uuid) from public, anon, authenticated;

do $$
declare
  inbox text := pg_get_functiondef('public.concern_inbox(uuid,text,integer,timestamptz,uuid)'::regprocedure);
  search text := pg_get_functiondef('public.search_concerns(uuid,text,integer)'::regprocedure);
  inbox_from text := 'jsonb_build_object(''id'', (r.c).id, ''title''';
  search_from text := 'jsonb_build_object(''concernId'', c.id, ''title''';
begin
  if position(inbox_from in inbox) = 0 then raise exception 'concern_inbox changed shape'; end if;
  if (length(search) - length(replace(search, search_from, ''))) / length(search_from) <> 2 then raise exception 'search_concerns changed shape'; end if;
  execute replace(inbox, inbox_from, 'jsonb_build_object(''id'', (r.c).id, ''academyId'', (r.c).academy_id, ''title''');
  execute replace(search, search_from, 'jsonb_build_object(''concernId'', c.id, ''academyId'', c.academy_id, ''title''');
end $$;
