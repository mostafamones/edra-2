// In-place V3 -> V9 conversion of the owner's Code Camp fixture only.
import { codeCampRunId as runId, codeCampId as academy, restoreCodeCampRoster } from "./code-camp-roster.mjs";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createSqlRunner, managementToken, resolveTarget, jsonLiteral } from "./connection.mjs";
import { probeDeliveryGuard } from "./create.mjs";
import { decryptSecret, encryptSecret, loadKey, randomPassword } from "./credentials.mjs";
import { reserveSql, scenarioAccounts, scenarioHash } from "./registry.mjs";
import { applyRefresh, lockReadySql, releaseSql, runBySlugSql } from "./refresh.mjs";
import { buildScenario, validateScenario } from "./scenario.mjs";
import { resolveV9Horizon } from "./v9/compiler.mjs";

const projectRef = "fgbcjlibwgxylfwmocgx";

const target = resolveTarget(projectRef, process.env);
const runSql = createSqlRunner(projectRef, { token: managementToken() });
const [run] = (await runSql(runBySlugSql(projectRef, "code-camp")))[0].result;
if (
  run?.id !== runId ||
  run.academy_id !== academy ||
  run.state !== "ready" ||
  run.locked ||
  !process.env.EDRA_DEV_DEVELOPER_IDS?.split(",")
    .map((x) => x.trim())
    .includes(run.developer_id)
)
  throw Error("Unexpected academy or developer");
const referenceDate = resolveV9Horizon().referenceDate;
const scenario = buildScenario({ recipeVersion: "edra-dev-v9", seed: run.seed, referenceDate, students: 280 });
const rows = await restoreCodeCampRoster(runSql, scenario);
const validation = validateScenario(scenario);
if (!validation.valid) throw Error(validation.errors.slice(0, 3).join(", "));
const extra = scenarioAccounts(scenario, runId).filter((a) => !rows.some((r) => r.logical_id === a.logicalId));
const hash = scenarioHash(scenario);
console.log({
  referenceDate,
  registered: rows.length,
  additionalStudents: extra.length,
  hash,
  expected: run.scenario_hash,
});
const admin = createClient(target.url, target.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
async function provision() {
  const key = loadKey();
  const token = randomUUID();
  if (!(await runSql(lockReadySql(runId, token, run.scenario_hash))).length) throw Error("Run busy");
  try {
    const reserved = (await runSql(reserveSql(runId, token, extra, run.developer_id)))[0].result;
    await probeDeliveryGuard(target, process.env.SEND_SMS_HOOK_SECRET, {
      phone: rows[0].phone,
      userId: rows[0].user_id,
    });
    const context = (a) => ({ purpose: "account-password", projectRef, runId, userId: a.userId });
    const pending = extra.filter((a) => reserved.some((r) => r.logical_id === a.logicalId && r.state === "reserved"));
    for (let i = 0; i < pending.length; i += 20) {
      const batch = pending.slice(i, i + 20);
      const seals = batch.map((a) => ({ id: a.userId, secret: encryptSecret(key, randomPassword(), context(a)) }));
      const saved =
        await runSql(`update edra_private.dev_accounts a set credential_ciphertext=coalesce(a.credential_ciphertext,b.secret)
        from jsonb_to_recordset(${jsonLiteral(seals)}) b(id uuid,secret text)
        where a.run_id='${runId}' and a.user_id=b.id and a.state='reserved' and a.source_run_id is null
          and exists(select 1 from edra_private.dev_runs where id=a.run_id and lock_token='${token}' and lock_expires_at>now())
        returning a.user_id,a.credential_ciphertext`);
      if (saved.length !== batch.length) throw Error("Reservation lost");
      for (const a of batch) {
        const password = decryptSecret(
          key,
          saved.find((s) => s.user_id === a.userId).credential_ciphertext,
          context(a),
        );
        const lookup = await admin.auth.admin.getUserById(a.userId);
        if (lookup.error?.status === 404) {
          const created = await admin.auth.admin.createUser({
            id: a.userId,
            phone: a.phone,
            password,
            phone_confirm: true,
            user_metadata: { full_name: a.displayName },
          });
          if (created.data.user?.id !== a.userId) throw Error("Provisioning failed: " + created.error?.code);
        } else if (lookup.data.user?.phone?.replace(/^\+/, "") !== a.phone.slice(1))
          throw Error("Unexpected Auth identity");
      }
      const marked =
        await runSql(`update edra_private.dev_accounts a set state='created' where run_id='${runId}' and state='reserved'
        and user_id in (select (x->>'id')::uuid from jsonb_array_elements(${jsonLiteral(seals.map(({ id }) => ({ id })))}) x)
        and exists(select 1 from edra_private.dev_runs where id=a.run_id and lock_token='${token}' and lock_expires_at>now()) returning logical_id`);
      if (marked.length !== batch.length) throw Error("Provisioning lock lost");
      console.log("Provisioned", i + batch.length);
    }
  } finally {
    await runSql(releaseSql(runId, token));
  }
}
if (process.argv[2] === "--provision" && process.argv[3] === run.scenario_hash && run.recipe_version === "edra-dev-v3")
  await provision();

if (process.argv[2] === "--apply" && process.argv[3] === run.scenario_hash && hash !== run.scenario_hash) {
  const objects = await runSql(
    `select id,bucket_id,name from storage.objects where position('${academy}' in name)>0 order by id`,
  );
  const media = await runSql(`select id,provider_asset_id,provider_upload_id,youtube_id from public.content_assets
    where academy_id='${academy}' and not placeholder order by id`);
  if (
    objects.some((o) => !o.name.startsWith(academy + "/")) ||
    objects.length !== 8 ||
    media.length !== 11 ||
    run.scenario_hash !== "607513cc63b1b60a5873a8e66c918b608b424a73a01beb84d8fe66305fb78246"
  )
    throw Error("Unexpected legacy inventory");
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const folder = (await import("node:os")).homedir() + "/.config/edra/code-camp";
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(folder + "/legacy-" + Date.now() + ".json", JSON.stringify({ media, objects }), {
    mode: 0o600,
    flag: "wx",
  });
  const plan = {
    run,
    scenario,
    hash,
    refusals: [],
    discardExternal: media.filter((m) => m.youtube_id).map((m) => m.id),
    conversion: { objects: objects.map((o) => o.id), media: media.map((m) => m.id) },
  };
  const result = await applyRefresh({ runSql, plan, expectHash: process.argv[3], projectRef });
  console.log(result.status);
  for (const bucket of new Set(objects.map((o) => o.bucket_id))) {
    const paths = objects.filter((o) => o.bucket_id === bucket).map((o) => o.name);
    const { error } = await admin.storage.from(bucket).remove(paths);
    if (error) throw Error("Check storage cleanup for " + bucket);
  }
}
