import assert from "node:assert/strict";
import { test } from "node:test";

import type { ParentLinkStatus, SetupResult, SetupService, SetupStatus } from "../../api/studentSetup.ts";
import { AccountScope } from "../../core/scope.ts";
import { START, deferred, fakeClock, flush } from "../registration/testSupport.ts";
import { postSetupDestination } from "./destination.ts";
import { SETUP_MESSAGES } from "./messages.ts";
import { PARENT_POLL_MS, StudentSetupFlow, levelsByStage } from "./setupFlow.ts";

const LINK_ID = "11111111-1111-4111-8111-111111111111";
const CODE_ID = "22222222-2222-4222-8222-222222222222";
const LINK = "https://wa.me/201000000000?text=EDRA-P-ABCDEFGHJKLM";
const PARENT = "+201112223334";
const OWN = "+201001234567";
const iso = (ms: number) => new Date(START + ms).toISOString();

const LEVELS: SetupStatus["levels"] = [
  { id: "preparatory-1", stage: "preparatory", label: "First Preparatory" },
  { id: "preparatory-2", stage: "preparatory", label: "Second Preparatory" },
  { id: "preparatory-3", stage: "preparatory", label: "Third Preparatory" },
  { id: "secondary-1", stage: "secondary", label: "First Secondary" },
  { id: "secondary-2", stage: "secondary", label: "Second Secondary" },
  { id: "secondary-3", stage: "secondary", label: "Third Secondary" },
];

const status = (overrides: Partial<SetupStatus> = {}): SetupStatus => ({
  nextStep: "parent",
  parent: { phone: null, verified: false },
  levelId: null,
  connectedAcademyCount: 0,
  parentMethods: ["whatsapp_link", "code"],
  parentLink: { status: "none" },
  levels: LEVELS,
  ...overrides,
});

const pendingLink = (overrides: Partial<Extract<ParentLinkStatus, { id: string }>> = {}): ParentLinkStatus => ({
  status: "pending",
  id: LINK_ID,
  phone: PARENT,
  expiresAt: iso(10 * 60_000),
  retryAt: iso(30_000),
  ...overrides,
});

const ok = <T>(value: T): SetupResult<T> => ({ ok: true, value });
const fail = (error: Extract<SetupResult<never>, { ok: false }>["error"], retryAfter?: number): SetupResult<never> =>
  ({ ok: false, error, ...(retryAfter ? { retryAfter } : {}) }) as SetupResult<never>;

/** Answers from a list; the last one repeats. */
function answers<T>(...values: SetupResult<T>[]) {
  let index = 0;
  return async () => values[Math.min(index++, values.length - 1)]!;
}

function setup(overrides: Partial<SetupService> = {}) {
  const time = fakeClock();
  const calls: Array<[string, unknown[]]> = [];
  const shared: string[] = [];
  const scope = new AccountScope("user-1");
  const defaults: SetupService = {
    readSetup: async () => ok(status()),
    openParentLink: async (phone) => ok({ id: LINK_ID, phone, link: LINK, expiresAt: iso(10 * 60_000), retryAt: iso(30_000) }),
    readParentLink: async () => ok(pendingLink()),
    withdrawParentLink: async () => ok(true),
    sendParentCode: async (phone) => ok({ id: CODE_ID, phone, expiresAt: iso(10 * 60_000), retryAt: iso(60_000) }),
    readParentCode: async () => ok({ challenge: null, retryAt: null }),
    verifyParentCode: async () => ok(null),
    cancelParentCode: async () => ok(null),
    chooseLevel: async () => ok(null),
    accountPhone: async () => OWN,
  };
  const merged = { ...defaults, ...overrides };
  const service = Object.fromEntries(
    Object.entries(merged).map(([name, method]) => [
      name,
      (...args: unknown[]) => {
        calls.push([name, args.slice(0, -1)]);
        return (method as (...a: unknown[]) => unknown)(...args);
      },
    ]),
  ) as unknown as SetupService;
  const flow = new StudentSetupFlow({
    service,
    scope,
    clock: time.clock,
    share: async (link) => void shared.push(link),
  });
  const names = () => calls.map(([name]) => name);
  return { flow, time, calls, names, shared, scope };
}

async function started(overrides: Partial<SetupService> = {}, active = true) {
  const context = setup(overrides);
  context.flow.start();
  context.flow.setActive(active);
  await flush();
  return context;
}

test("routes only by the service's next step after sign-in or restore", async () => {
  for (const [nextStep, phase] of [
    ["parent", "parent"],
    ["level", "level"],
    ["join", "complete"],
    ["done", "complete"],
  ] as const) {
    const { flow } = await started({ readSetup: async () => ok(status({ nextStep, parent: { phone: PARENT, verified: nextStep !== "parent" } })) });
    assert.equal(flow.phase, phase, nextStep);
    if (phase === "complete") assert.equal(flow.status?.nextStep, nextStep);
  }
});

test("a failed status read offers Try again; a staff account is blocked", async () => {
  const { flow, names } = await started({ readSetup: answers<SetupStatus>(fail("network"), ok(status({ nextStep: "done" }))) });
  assert.equal(flow.phase, "failed");
  assert.equal(flow.formError, SETUP_MESSAGES.network);
  flow.retry();
  await flush();
  assert.equal(flow.phase, "complete");
  assert.deepEqual(names().filter((name) => name === "readSetup").length, 2);

  const staff = await started({ readSetup: async () => fail("student_required") });
  assert.equal(staff.flow.phase, "blocked");
});

test("the parent number must be an Egyptian mobile and differ from the login number", async () => {
  const { flow, names } = await started();
  assert.equal(flow.parentStep, "phone");
  assert.equal(await flow.submitPhone("whatsapp_link"), "phone");
  assert.equal(flow.phoneError, SETUP_MESSAGES.phoneRequired);
  flow.setParentPhone("0123");
  assert.equal(await flow.submitPhone("whatsapp_link"), "phone");
  assert.equal(flow.phoneError, SETUP_MESSAGES.phoneInvalid);
  flow.setParentPhone("0100 123 4567");
  assert.equal(await flow.submitPhone("whatsapp_link"), "phone");
  assert.equal(flow.phoneError, SETUP_MESSAGES.samePhone);
  assert.ok(!names().includes("openParentLink"), "nothing is sent for the login number");
});

test("the service's SAME_PHONE refusal is shown on the field too", async () => {
  const { flow } = await started({ accountPhone: async () => null, openParentLink: async () => fail("same_phone") });
  flow.setParentPhone("01001234567");
  assert.equal(await flow.submitPhone("whatsapp_link"), "phone");
  assert.equal(flow.phoneError, SETUP_MESSAGES.samePhone);
  assert.equal(flow.parentStep, "phone");
});

test("a WhatsApp link is shared, then checked only while active until the parent's message verifies it", async () => {
  let reads = 0;
  const { flow, time, shared, calls, names } = await started({
    readParentLink: async () => (++reads >= 3 ? ok(pendingLink({ status: "verified" })) : ok(pendingLink())),
    readSetup: answers(ok(status()), ok(status({ nextStep: "level", parent: { phone: PARENT, verified: true } }))),
  });
  flow.setParentPhone("011 1222 3334");
  await flow.submitPhone("whatsapp_link");
  assert.deepEqual(calls.find(([name]) => name === "openParentLink")![1], [PARENT]);
  assert.equal(flow.parentStep, "link");
  assert.deepEqual(shared, [LINK]);

  await time.advance(PARENT_POLL_MS);
  assert.equal(reads, 1);
  flow.setActive(false);
  await time.advance(PARENT_POLL_MS * 5);
  assert.equal(reads, 1, "no checks in the background");
  flow.setActive(true); // Returning checks at once.
  await flush();
  assert.equal(reads, 2);
  await time.advance(PARENT_POLL_MS);
  assert.equal(reads, 3);
  assert.equal(flow.phase, "level");
  assert.equal(names().filter((name) => name === "readSetup").length, 2);
  assert.equal(flow.link, null);
});

test("failing checks keep waiting, say so, and recover", async () => {
  const { flow, time } = await started({
    readParentLink: answers<ParentLinkStatus>(fail("network"), fail("network"), ok(pendingLink())),
  });
  flow.setParentPhone("01112223334");
  await flow.submitPhone("whatsapp_link");
  await time.advance(PARENT_POLL_MS);
  assert.equal(flow.offline, false);
  await time.advance(PARENT_POLL_MS);
  assert.equal(flow.offline, true);
  await time.advance(PARENT_POLL_MS);
  assert.equal(flow.offline, false);
  assert.equal(flow.linkState, "waiting");
});

test("an expired, locked or replaced link ends; a new link waits for retryAt", async () => {
  for (const [answer, message] of [
    [ok(pendingLink({ status: "expired" })), SETUP_MESSAGES.linkExpired],
    [ok(pendingLink({ status: "locked" })), SETUP_MESSAGES.linkLocked],
    [ok(pendingLink({ status: "superseded" })), SETUP_MESSAGES.linkSuperseded],
    [ok(pendingLink({ id: "33333333-3333-4333-8333-333333333333" })), SETUP_MESSAGES.linkSuperseded],
    [ok<ParentLinkStatus>({ status: "none" }), SETUP_MESSAGES.linkSuperseded],
  ] as const) {
    const { flow, time, names } = await started({ readParentLink: async () => answer });
    flow.setParentPhone("01112223334");
    await flow.submitPhone("whatsapp_link");
    await time.advance(PARENT_POLL_MS);
    assert.equal(flow.linkState, "ended");
    assert.equal(flow.formError, message);
    assert.equal(flow.link?.link, null, "an ended link can't be shared again");
    await flow.newLink();
    assert.equal(names().filter((name) => name === "openParentLink").length, 1, "before retryAt");
    await time.advance(30_000);
    await flow.newLink();
    assert.equal(names().filter((name) => name === "openParentLink").length, 2);
    assert.equal(flow.linkState, "waiting");
  }
});

test("a link past its expiry and delivery grace ends locally, even offline", async () => {
  const { flow, time } = await started({ readParentLink: async () => fail("network") });
  flow.setParentPhone("01112223334");
  await flow.submitPhone("whatsapp_link");
  flow.setActive(false);
  await time.advance(16 * 60_000);
  flow.setActive(true);
  await flush();
  assert.equal(flow.linkState, "ended");
  assert.equal(flow.formError, SETUP_MESSAGES.linkExpired);
});

test("links turned off fall back to a code for the same number", async () => {
  const { flow, calls } = await started({ openParentLink: async () => fail("link_unavailable") });
  flow.setParentPhone("01112223334");
  assert.equal(await flow.submitPhone("whatsapp_link"), "code");
  assert.equal(flow.parentStep, "code");
  assert.deepEqual(calls.find(([name]) => name === "sendParentCode")![1], [PARENT]);
  assert.equal(flow.canUseLink, false);
});

test("an interrupted link is restored without its URL; it keeps being checked and can be replaced", async () => {
  const { flow, time, names } = await started({ readSetup: async () => ok(status({ parentLink: pendingLink() })) });
  assert.equal(flow.phase, "parent");
  assert.equal(flow.parentStep, "link");
  assert.equal(flow.link?.link, null);
  assert.equal(flow.link?.phone, PARENT);
  assert.ok(names().includes("readParentLink"), "checked at once");
  await time.advance(30_000);
  await flow.newLink();
  assert.ok(names().includes("openParentLink"));
  assert.equal(flow.link?.link, LINK);
});

test("a slow status check cannot stall polling for a replacement link", async () => {
  const old = deferred<SetupResult<ParentLinkStatus>>();
  let checks = 0;
  const { flow, time } = await started({
    readSetup: async () => ok(status({ parentLink: pendingLink({ retryAt: iso(0) }) })),
    readParentLink: async () => ++checks === 1 ? old.promise : ok(pendingLink()),
  });
  await flow.newLink();
  await time.advance(PARENT_POLL_MS);
  assert.equal(checks, 2);
  old.resolve(ok({ status: "none" }));
  await flush();
  await time.advance(PARENT_POLL_MS);
  assert.equal(checks, 3);
  assert.equal(flow.link?.link, LINK);
});

test("an interrupted code is restored with its resend time", async () => {
  const { flow } = await started({
    readSetup: async () => ok(status({ parentMethods: ["code"], parentLink: null })),
    readParentCode: async () => ok({ challenge: { id: CODE_ID, phone: PARENT, expiresAt: iso(600_000), retryAt: iso(45_000) }, retryAt: iso(45_000) }),
  });
  assert.equal(flow.parentStep, "code");
  assert.equal(flow.codeChallenge?.id, CODE_ID);
  assert.equal(flow.resendAt, START + 45_000);
});

test("an ended link prefills its number; no open code waits for the server's retry time", async () => {
  const { flow, time } = await started({
    readSetup: async () => ok(status({ parentLink: pendingLink({ status: "expired" }) })),
    readParentCode: async () => ok({ challenge: null, retryAt: iso(20_000) }),
  });
  assert.equal(flow.parentStep, "phone");
  assert.equal(flow.parentPhone, "1112223334");
  await flow.submitPhone("code");
  assert.equal(flow.formError, SETUP_MESSAGES.cooldown);
  await time.advance(20_000);
  assert.equal(await flow.submitPhone("code"), "code");
});

test("codes: incorrect retries, ended codes need a new one, resends wait", async () => {
  const { flow, time, names } = await started({
    readSetup: answers(ok(status({ parentMethods: ["code"] })), ok(status({ nextStep: "level", parent: { phone: PARENT, verified: true } }))),
    verifyParentCode: answers<null>(fail("incorrect_code"), fail("code_ended"), ok(null)),
  });
  flow.setParentPhone("01112223334");
  assert.equal(await flow.submitPhone("code"), "code");
  assert.equal(await flow.verifyCode(), "code");
  assert.equal(flow.codeError, SETUP_MESSAGES.codeRequired);
  flow.setCode("١٢٣٤٥٦");
  assert.equal(flow.code, "123456");
  assert.equal(await flow.verifyCode(), "code");
  assert.equal(flow.codeError, SETUP_MESSAGES.incorrectCode);
  flow.setCode("123456");
  await flow.verifyCode();
  assert.equal(flow.codeEnded, true);
  assert.equal(flow.formError, SETUP_MESSAGES.codeEnded);
  await flow.resendCode();
  assert.equal(names().filter((name) => name === "sendParentCode").length, 1, "before retryAt");
  await time.advance(60_000);
  assert.equal(await flow.resendCode(), "code");
  assert.equal(flow.codeEnded, false);
  assert.equal(flow.notice, SETUP_MESSAGES.codeResent);
  flow.setCode("654321");
  await flow.verifyCode();
  assert.equal(flow.phase, "level");
});

test("changing the number withdraws the challenge first; a failed withdrawal keeps the step", async () => {
  const { flow, calls } = await started({ withdrawParentLink: answers<boolean>(fail("network"), ok(true)) });
  flow.setParentPhone("01112223334");
  await flow.submitPhone("whatsapp_link");
  await flow.changeNumber();
  assert.equal(flow.parentStep, "link");
  assert.equal(flow.formError, SETUP_MESSAGES.cancelFailed);
  assert.equal(await flow.changeNumber(), "phone");
  assert.equal(flow.parentStep, "phone");
  assert.equal(flow.parentPhone, "1112223334");
  assert.deepEqual(calls.filter(([name]) => name === "withdrawParentLink").map(([, args]) => args), [[LINK_ID], [LINK_ID]]);
});

test("cancelling a code challenge clears the number; back steps out of a challenge only", async () => {
  const { flow, names } = await started();
  assert.equal(flow.back(), false);
  flow.setParentPhone("01112223334");
  await flow.submitPhone("code");
  assert.equal(flow.back(), true);
  await flush();
  assert.ok(names().includes("cancelParentCode"));
  assert.equal(flow.parentStep, "phone");
  assert.equal(flow.parentPhone, "");
});

test("SETUP_COMPLETE reloads setup instead of failing", async () => {
  const { flow } = await started({
    readSetup: answers(ok(status()), ok(status({ nextStep: "level", parent: { phone: PARENT, verified: true } }))),
    openParentLink: async () => fail("setup_complete"),
  });
  flow.setParentPhone("01112223334");
  await flow.submitPhone("whatsapp_link");
  await flush();
  assert.equal(flow.phase, "level");
});

test("throttled challenges wait for Retry-After", async () => {
  const { flow, time, names } = await started({ openParentLink: answers(fail("cooldown", 30), ok({ id: LINK_ID, phone: PARENT, link: LINK, expiresAt: iso(600_000), retryAt: iso(30_000) })) });
  flow.setParentPhone("01112223334");
  await flow.submitPhone("whatsapp_link");
  assert.equal(flow.formError, SETUP_MESSAGES.cooldown);
  await flow.submitPhone("whatsapp_link");
  assert.equal(names().filter((name) => name === "openParentLink").length, 1);
  await time.advance(30_000);
  await flow.submitPhone("whatsapp_link");
  assert.equal(flow.parentStep, "link");
});

test("levels are chosen by stage, then First, Second or Third; switching stage clears another stage's level", async () => {
  const groups = levelsByStage(LEVELS);
  assert.deepEqual(groups.map((group) => [group.stage, group.levels.length]), [["preparatory", 3], ["secondary", 3]]);
  const { flow, calls } = await started({
    readSetup: answers(ok(status({ nextStep: "level", parent: { phone: PARENT, verified: true } })), ok(status({ nextStep: "join", levelId: "secondary-2" }))),
  });
  assert.equal(flow.stage, "preparatory");
  assert.equal(await flow.finish(), "level");
  assert.equal(flow.levelError, SETUP_MESSAGES.levelRequired);
  flow.selectLevel("preparatory-3");
  flow.selectStage("secondary");
  assert.equal(flow.levelId, null);
  flow.selectLevel("secondary-2");
  await flow.finish();
  assert.deepEqual(calls.find(([name]) => name === "chooseLevel")![1], ["secondary-2"]);
  assert.equal(flow.phase, "complete");
  assert.equal(flow.status?.nextStep, "join");
});

test("a lost level answer repeats the same level; PROFILE_INCOMPLETE defers to the service", async () => {
  const { flow, calls } = await started({
    readSetup: answers(ok(status({ nextStep: "level", parent: { phone: PARENT, verified: true } })), ok(status({ nextStep: "done", levelId: "secondary-1", connectedAcademyCount: 1 }))),
    chooseLevel: answers<null>(fail("network"), fail("profile_incomplete")),
  });
  flow.selectLevel("secondary-1");
  await flow.finish();
  assert.equal(flow.formError, SETUP_MESSAGES.network);
  assert.equal(flow.levelId, "secondary-1");
  await flow.finish();
  assert.deepEqual(calls.filter(([name]) => name === "chooseLevel").map(([, args]) => args), [["secondary-1"], ["secondary-1"]]);
  assert.equal(flow.phase, "complete");
  assert.equal(flow.status?.nextStep, "done");
});

test("returning to the app re-reads setup so a step finished elsewhere is not asked again", async () => {
  const { flow } = await started({
    readSetup: answers(ok(status()), ok(status({ nextStep: "level", parent: { phone: PARENT, verified: true } }))),
  });
  flow.setParentPhone("0111");
  flow.setActive(false);
  flow.setActive(true);
  await flush();
  assert.equal(flow.phase, "level");
});

test("a quiet refresh keeps the current step and input when nothing changed", async () => {
  const { flow } = await started();
  flow.setParentPhone("0111");
  flow.setActive(false);
  flow.setActive(true);
  await flush();
  assert.equal(flow.phase, "parent");
  assert.equal(flow.parentPhone, "0111");
});

test("sign-out (scope end) and disposal ignore late answers and clear the challenge", async () => {
  const gate = deferred<SetupResult<null>>();
  const { flow, scope } = await started({ verifyParentCode: () => gate.promise });
  flow.setParentPhone("01112223334");
  await flow.submitPhone("code");
  flow.setCode("123456");
  const verifying = flow.verifyCode();
  scope.end();
  flow.dispose();
  gate.resolve(ok(null));
  assert.equal(await verifying, null);
  assert.equal(flow.codeChallenge, null);
  assert.equal(flow.code, "");
  assert.equal(flow.parentPhone, "");
  assert.equal(flow.phase, "parent");
});

test("a load that finishes after the account ended commits nothing", async () => {
  const gate = deferred<SetupResult<SetupStatus>>();
  const { flow, scope } = setup({ readSetup: () => gate.promise });
  flow.start();
  scope.end();
  gate.resolve(ok(status({ nextStep: "done" })));
  await flush();
  assert.equal(flow.phase, "loading");
  assert.equal(flow.status, null);
});

test("post-setup destination keeps a pending invitation through setup", () => {
  assert.equal(postSetupDestination("join", true), "invitation");
  assert.equal(postSetupDestination("done", true), "invitation");
  assert.equal(postSetupDestination("join", false), "joinOptions");
  assert.equal(postSetupDestination("done", false), "home");
});
