-- The V9 branch can be tested independently of the stacked CLI branch. Ensure the
-- composite target used by the window foreign key exists when the multi-academy
-- migration is present only through the base branch.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'edra_private.dev_accounts'::regclass
      and conname = 'dev_accounts_run_user_unique'
  ) then
    alter table edra_private.dev_accounts
      add constraint dev_accounts_run_user_unique unique (run_id, user_id);
  end if;
end;
$$;

-- Only the trusted development credential CLI issues these windows. A password alone
-- still grants no application access to an ordinary generated account.
create table edra_private.dev_student_login_windows (
  run_id uuid not null,
  user_id uuid primary key,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  foreign key (run_id,user_id) references edra_private.dev_accounts(run_id,user_id) on delete cascade,
  check (expires_at > issued_at and expires_at <= issued_at + interval '4 hours')
);
alter table edra_private.dev_student_login_windows enable row level security;
revoke all on edra_private.dev_student_login_windows from public, anon, authenticated, service_role;

create or replace function edra_private.dev_session_authorized(p_session_id uuid, p_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from edra_private.dev_controls c
    join edra_private.dev_commands m on m.control_id = c.id and m.session_id = c.current_session_id
    join edra_private.dev_runs r on r.id = c.run_id
    join edra_private.dev_accounts a on a.run_id = r.id and a.logical_id = c.current_logical_id and a.user_id = p_user_id
    where c.current_session_id = p_session_id and m.user_id = p_user_id and m.revoked_at is null
      and edra_private.dev_control_live(c) and edra_private.dev_account_usable(a, r)
  ) or exists (
    select 1 from edra_private.dev_agent_sessions s
    where s.session_id = p_session_id and s.user_id = p_user_id and edra_private.dev_agent_session_live(s)
  ) or exists (
    select 1 from edra_private.dev_student_login_windows w
    join edra_private.dev_accounts a on a.run_id=w.run_id and a.user_id=w.user_id
    join edra_private.dev_runs r on r.id=a.run_id
    join edra_private.dev_developers d on d.user_id=r.developer_id
    join auth.sessions s on s.user_id=w.user_id and s.id=p_session_id
    where w.user_id=p_user_id and w.issued_at <= s.created_at and now()<w.expires_at
      and (s.not_after is null or now()<s.not_after)
      and r.project_ref='fgbcjlibwgxylfwmocgx' and a.source_run_id is null and a.kind='student'
      and edra_private.dev_account_usable(a,r)
      and exists (select 1 from auth.mfa_amr_claims m where m.session_id=s.id and m.authentication_method='password')
      and not exists (select 1 from edra_private.dev_commands c where c.session_id=s.id)
      and not exists (select 1 from edra_private.dev_agent_sessions g where g.session_id=s.id)
      and not exists (select 1 from public.academy_memberships m where m.user_id=w.user_id)
      and not exists (select 1 from public.academy_student_profiles p where p.user_id=w.user_id
        and not exists (select 1 from edra_private.dev_accounts b join edra_private.dev_runs t on t.id=b.run_id
          where b.user_id=w.user_id and t.academy_id=p.academy_id and t.project_ref=r.project_ref
            and t.developer_id=r.developer_id and b.kind='student' and edra_private.dev_account_usable(b,t)))
  );
$$;
revoke all on function edra_private.dev_session_authorized(uuid,uuid) from public,anon,authenticated,service_role;
