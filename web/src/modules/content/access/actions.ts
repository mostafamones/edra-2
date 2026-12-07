import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  loadAccessWorkspace as loadAccessWorkspaceServer,
  loadAccessHistory as loadAccessHistoryServer,
  loadLearningLesson as loadLearningLessonServer,
  grantLessonAccess as grantLessonAccessServer,
  revokeLessonAccess as revokeLessonAccessServer,
  redeemLessonCode as redeemLessonCodeServer,
  extendMyLessonAccess as extendMyLessonAccessServer,
  openLearningMaterial as openLearningMaterialServer,
} from "./actions.server";

const loadAccessWorkspaceFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => loadAccessWorkspaceServer(...(data.args as Parameters<typeof loadAccessWorkspaceServer>)));

export async function loadAccessWorkspace(...args: Parameters<typeof loadAccessWorkspaceServer>): Promise<Awaited<ReturnType<typeof loadAccessWorkspaceServer>>> {
  return loadAccessWorkspaceFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof loadAccessWorkspaceServer>>>;
}

const loadAccessHistoryFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => loadAccessHistoryServer(...(data.args as Parameters<typeof loadAccessHistoryServer>)));

export async function loadAccessHistory(...args: Parameters<typeof loadAccessHistoryServer>): Promise<Awaited<ReturnType<typeof loadAccessHistoryServer>>> {
  return loadAccessHistoryFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof loadAccessHistoryServer>>>;
}

const loadLearningLessonFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => loadLearningLessonServer(...(data.args as Parameters<typeof loadLearningLessonServer>)));

export async function loadLearningLesson(...args: Parameters<typeof loadLearningLessonServer>): Promise<Awaited<ReturnType<typeof loadLearningLessonServer>>> {
  return loadLearningLessonFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof loadLearningLessonServer>>>;
}

const grantLessonAccessFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => grantLessonAccessServer(...(data.args as Parameters<typeof grantLessonAccessServer>)));

export async function grantLessonAccess(...args: Parameters<typeof grantLessonAccessServer>): Promise<Awaited<ReturnType<typeof grantLessonAccessServer>>> {
  return grantLessonAccessFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof grantLessonAccessServer>>>;
}

const revokeLessonAccessFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => revokeLessonAccessServer(...(data.args as Parameters<typeof revokeLessonAccessServer>)));

export async function revokeLessonAccess(...args: Parameters<typeof revokeLessonAccessServer>): Promise<Awaited<ReturnType<typeof revokeLessonAccessServer>>> {
  return revokeLessonAccessFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof revokeLessonAccessServer>>>;
}

const redeemLessonCodeFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => redeemLessonCodeServer(...(data.args as Parameters<typeof redeemLessonCodeServer>)));

export async function redeemLessonCode(...args: Parameters<typeof redeemLessonCodeServer>): Promise<Awaited<ReturnType<typeof redeemLessonCodeServer>>> {
  return redeemLessonCodeFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof redeemLessonCodeServer>>>;
}

const extendMyLessonAccessFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => extendMyLessonAccessServer(...(data.args as Parameters<typeof extendMyLessonAccessServer>)));

export async function extendMyLessonAccess(...args: Parameters<typeof extendMyLessonAccessServer>): Promise<Awaited<ReturnType<typeof extendMyLessonAccessServer>>> {
  return extendMyLessonAccessFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof extendMyLessonAccessServer>>>;
}

const openLearningMaterialFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => openLearningMaterialServer(...(data.args as Parameters<typeof openLearningMaterialServer>)));

export async function openLearningMaterial(...args: Parameters<typeof openLearningMaterialServer>): Promise<Awaited<ReturnType<typeof openLearningMaterialServer>>> {
  return openLearningMaterialFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof openLearningMaterialServer>>>;
}
