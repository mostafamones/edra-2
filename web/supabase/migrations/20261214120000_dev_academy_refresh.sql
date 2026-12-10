-- In-place refresh of a registered synthetic development academy (web/scripts/dev-academy/README.md "Refresh").
--
-- * dev_runs.identity_recipe names the recipe whose people (names, logins, parent contacts and student total) the
--   current scenario keeps; null means the run's own recipe. A refresh rebuilds the academy's history from a newer
--   recipe while keeping the run, academy ID, slug, registered accounts and their logins, so the recipe changes and
--   the identity basis records the original one.
-- * dev_refreshes is the append-only history of completed refreshes: previous and new recipe, scenario hash and
--   inputs. Nothing here is readable or writable by browser or service roles; the CLI uses a privileged connection.
-- * The refresh itself runs in one CLI transaction (scripts/dev-academy/sql/refresh.sql then load.sql) under the
--   run's lock token. No product table or function changes.
begin;

alter table edra_private.dev_runs add column identity_recipe text
  check (identity_recipe is null or identity_recipe ~ '^edra-dev-v[0-9]+$');
alter table edra_private.dev_runs add column refreshed_at timestamptz;

create table edra_private.dev_refreshes (
  id uuid primary key,
  run_id uuid not null references edra_private.dev_runs (id),
  from_recipe text not null,
  from_hash text not null check (from_hash ~ '^[0-9a-f]{64}$'),
  to_recipe text not null,
  to_hash text not null check (to_hash ~ '^[0-9a-f]{64}$'),
  identity_recipe text not null,
  seed text not null,
  reference_date date not null,
  refreshed_at timestamptz not null default now(),
  constraint dev_refreshes_changes check (from_hash <> to_hash)
);
create index dev_refreshes_run_idx on edra_private.dev_refreshes (run_id, refreshed_at);

create function edra_private.dev_refreshes_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'dev_refreshes is append-only'; end $$;
create trigger dev_refreshes_history before update or delete on edra_private.dev_refreshes
for each row execute function edra_private.dev_refreshes_append_only();

alter table edra_private.dev_refreshes enable row level security;
revoke all on edra_private.dev_refreshes from public, anon, authenticated, service_role;
revoke all on function edra_private.dev_refreshes_append_only() from public, anon, authenticated, service_role;

commit;
