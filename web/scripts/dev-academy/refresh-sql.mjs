// SQL of the in-place refresh transaction (see refresh.mjs). Free of npm dependencies, so the disposable database
// CI fixture runs exactly this body.
import { jsonLiteral, sqlLiteral } from "./connection.mjs";
import { loadScript, sqlFile } from "./load-script.mjs";
import { uuid } from "./registry.mjs";
import { expectedCounts, OPTIONAL_COUNTS } from "./verify.mjs";

const LOCK_MINUTES = 30;
// The server gives up (and rolls back) before the client's HTTP timeout (refresh.mjs APPLY_TIMEOUT_MS = 600 s), so
// once the client times out the transaction has either committed already or will not commit.
export const SERVER_DEADLINE_SECONDS = 540;

/**
 * Everything the refresh transaction runs once pg_temp.fx holds the document: checks and purge, the load, baseline
 * verification of the loaded dataset (raising on any difference), the refresh record and the registry update.
 */
export function refreshBody(ctx) {
  const verify = sqlFile("verify.sql").replace("with run as (", "create temp table refresh_report on commit drop as\nwith run as (");
  return `${sqlFile("refresh.sql")}
${loadScript()}
update public.academy_memberships m set role = d.role, suspended_at = d.suspended_at, suspended_by = d.suspended_by
from pg_temp.fx_developer_membership d where m.academy_id = d.academy_id and m.user_id = d.user_id;
${verify}
do $assert$
declare report jsonb := (select result from refresh_report); expected jsonb := ${jsonLiteral(expectedCounts(ctx.scenario))}; entry record;
  optional text[] := ${sqlLiteral(`{${[...OPTIONAL_COUNTS].join(",")}}`)}::text[];
begin
  if report->'failures' <> '[]'::jsonb or report->'baseline_failures' <> '[]'::jsonb then
    raise exception 'dev-academy: refreshed dataset failed verification: %, %', report->'failures', report->'baseline_failures';
  end if;
  for entry in select * from jsonb_each(expected) loop
    if entry.key = any (optional) and jsonb_typeof(report->'counts'->entry.key) = 'null' then continue; end if;
    if report->'counts'->entry.key is distinct from entry.value then
      raise exception 'dev-academy: refreshed % expected %, found %', entry.key, entry.value, report->'counts'->entry.key;
    end if;
  end loop;
  if report->'counts'->'effects' <> report->'counts'->'effects_suppressed' then
    raise exception 'dev-academy: refreshed synthetic effects are not all suppressed';
  end if;
end $assert$;
insert into edra_private.dev_refreshes (id, run_id, from_recipe, from_hash, to_recipe, to_hash, identity_recipe, seed, reference_date)
select '${uuid(ctx.refreshId)}', r.id, r.recipe_version, r.scenario_hash, ${sqlLiteral(ctx.scenario.config.recipeVersion)}, ${sqlLiteral(ctx.hash)},
  ${sqlLiteral(ctx.scenario.config.identityRecipe)}, ${sqlLiteral(ctx.scenario.config.seed)}, ${sqlLiteral(ctx.scenario.config.referenceDate)}::date
from edra_private.dev_runs r where r.id = '${uuid(ctx.runId)}';
update edra_private.dev_runs set recipe_version = ${sqlLiteral(ctx.scenario.config.recipeVersion)}, scenario_hash = ${sqlLiteral(ctx.hash)},
  reference_date = ${sqlLiteral(ctx.scenario.config.referenceDate)}::date, student_count = ${Number(ctx.scenario.config.studentCount)},
  identity_recipe = ${sqlLiteral(ctx.scenario.config.identityRecipe)}, refreshed_at = now(), updated_at = now(),
  lock_token = null, lock_expires_at = null
where id = '${ctx.runId}' and lock_token = '${uuid(ctx.lockToken)}';`;
}

/** The refresh document staged for the transaction. */
export const refreshDocument = (ctx) => JSON.stringify({
  mode: "refresh", lockToken: ctx.lockToken, expectedHash: ctx.expectedHash, scenarioHash: ctx.hash, projectRef: ctx.projectRef,
  academySlug: ctx.academySlug, conversion: ctx.conversion, discardExternal: ctx.discardExternal ?? [], discardStudentLinks: ctx.discardStudentLinks ?? [],
  scenario: ctx.scenario,
});

/** The refresh transaction for exactly `count` staged pieces. */
export function refreshSql(ctx, count) {
  return `begin;
set local statement_timeout = '${SERVER_DEADLINE_SECONDS}s';
select set_config('edra.refresh_deadline', (clock_timestamp() + interval '${SERVER_DEADLINE_SECONDS} seconds')::text, true);
-- First the run row, so a confirmation read (confirmSql) waits for this transaction to end.
select 1 from edra_private.dev_runs where id = '${uuid(ctx.runId)}' for update;
select set_config('edra.dev_run', '${uuid(ctx.runId)}', true);
do $$ begin
  if (select count(*) <> ${Number(count)} or coalesce(max(seq), -1) <> ${Number(count) - 1}
      from edra_private.dev_load_parts where run_id = '${ctx.runId}') then
    raise exception 'dev-academy: staged load document is incomplete';
  end if;
end $$;
create temp table fx on commit drop as
  select string_agg(part, '' order by seq)::jsonb as doc from edra_private.dev_load_parts where run_id = '${ctx.runId}';
do $$ begin
  if (select doc->>'scenarioHash' from pg_temp.fx) is distinct from ${sqlLiteral(ctx.hash)} then
    raise exception 'dev-academy: staged load document differs from the planned scenario';
  end if;
end $$;
${refreshBody(ctx)}
delete from edra_private.dev_load_parts where run_id = '${ctx.runId}';
do $$ begin
  if clock_timestamp() > current_setting('edra.refresh_deadline')::timestamptz then
    raise exception 'dev-academy: refresh passed its server deadline; rolled back';
  end if;
end $$;
commit;
select jsonb_build_object('refreshed', true) as result;`;
}

export function lockReadySql(runId, token, expectedHash) {
  return `update edra_private.dev_runs set lock_token = '${uuid(token)}', lock_expires_at = now() + interval '${LOCK_MINUTES} minutes', updated_at = now()
  where id = '${uuid(runId)}' and state = 'ready' and scenario_hash = ${sqlLiteral(expectedHash)}
    and (lock_token is null or lock_expires_at <= now())
    and not exists (select 1 from edra_private.dev_controls c where c.run_id = '${runId}' and c.ended_at is null and c.expires_at > now())
  returning jsonb_build_object('locked', true) as result;`;
}

export function releaseSql(runId, token) {
  return `with cleared as (delete from edra_private.dev_load_parts where run_id = '${uuid(runId)}'
    and exists (select 1 from edra_private.dev_runs where id = '${runId}' and lock_token = '${uuid(token)}') returning 1)
  update edra_private.dev_runs set lock_token = null, lock_expires_at = null, updated_at = now()
  where id = '${runId}' and lock_token = '${token}'
  returning jsonb_build_object('released', true, 'parts', (select count(*) from cleared)) as result;`;
}


/** The registered run, read under its row lock: waits until a refresh transaction that is still running ends. */
export const confirmSql = (runId) => `select to_jsonb(r) - 'lock_token' as result from edra_private.dev_runs r
  where r.id = '${uuid(runId)}' for update;`;
