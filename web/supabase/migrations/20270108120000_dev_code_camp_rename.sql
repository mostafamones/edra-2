-- One-time owner-requested rename. No permanent slug exception or callable privileged function.
-- Replay on installations without this specific fixture does nothing. To reverse, swap the
-- slug/name pairs in a new migration after checking the original slug is still free.
do $migration$
declare
  target constant uuid := 'c6c6d388-e7e1-7e94-e2ec-60219c2bc597';
  fixture constant uuid := 'aa0f29a1-cb4d-41f2-b44a-57211cc38e8a';
begin
  perform 1 from edra_private.dev_runs where id = fixture and academy_id = target
    and project_ref = 'fgbcjlibwgxylfwmocgx' for update;
  if not found then return; end if;
  if exists (select 1 from public.academies where id = target and slug = 'code-camp' and name = 'Code Camp') then return; end if;
  if not exists (select 1 from edra_private.dev_runs where id = fixture and state = 'ready'
      and (lock_token is null or lock_expires_at <= now()))
    or exists (select 1 from edra_private.dev_controls where run_id = fixture and ended_at is null and expires_at > now())
    or exists (select 1 from edra_private.dev_agent_sessions where run_id = fixture and ended_at is null and expires_at > now())
  then raise exception 'Code Camp fixture is busy'; end if;

  -- Transactional DDL: concurrent writers never see the intermediate trigger definition.
  lock table public.academies in share row exclusive mode;
  create or replace trigger academies_slug_immutable before update of slug on public.academies
    for each row when (old.id <> 'c6c6d388-e7e1-7e94-e2ec-60219c2bc597'::uuid
      or old.slug <> 'edra-dev-aa0f29a1' or new.slug <> 'code-camp')
    execute function public.prevent_academy_slug_change();
  update public.academies set name = 'Code Camp', slug = 'code-camp'
    where id = target and slug = 'edra-dev-aa0f29a1' and name = 'Coding Heaven';
  if not found then raise exception 'Unexpected legacy academy identity'; end if;
  create or replace trigger academies_slug_immutable before update of slug on public.academies
    for each row execute function public.prevent_academy_slug_change();
end $migration$;
