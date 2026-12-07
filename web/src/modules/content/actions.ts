import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  loadWorkspace as loadWorkspaceServer,
  loadLesson as loadLessonServer,
  loadLessonHistory as loadLessonHistoryServer,
  loadLessonPanels as loadLessonPanelsServer,
  createLesson as createLessonServer,
  saveLesson as saveLessonServer,
  changeLesson as changeLessonServer,
  saveLessonVersion as saveLessonVersionServer,
  publishLessonEdits as publishLessonEditsServer,
  copyLesson as copyLessonServer,
  loadLessonPublication as loadLessonPublicationServer,
  scheduleLessonPublication as scheduleLessonPublicationServer,
  cancelLessonPublication as cancelLessonPublicationServer,
  assessmentOptions as assessmentOptionsServer,
  reuseMaterial as reuseMaterialServer,
  createAttachedAssessment as createAttachedAssessmentServer,
} from "./actions.server";

const loadWorkspaceFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.string()]) }))
  .handler(({ data }) => loadWorkspaceServer(...(data.args as Parameters<typeof loadWorkspaceServer>)));

export async function loadWorkspace(...args: Parameters<typeof loadWorkspaceServer>): Promise<Awaited<ReturnType<typeof loadWorkspaceServer>>> {
  return loadWorkspaceFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof loadWorkspaceServer>>>;
}

const loadLessonFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.string(), z.string()]) }))
  .handler(({ data }) => loadLessonServer(...(data.args as Parameters<typeof loadLessonServer>)));

export async function loadLesson(...args: Parameters<typeof loadLessonServer>): Promise<Awaited<ReturnType<typeof loadLessonServer>>> {
  return loadLessonFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof loadLessonServer>>>;
}

const loadLessonHistoryFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown(), z.unknown()]) }))
  .handler(({ data }) => loadLessonHistoryServer(...(data.args as Parameters<typeof loadLessonHistoryServer>)));

export async function loadLessonHistory(...args: Parameters<typeof loadLessonHistoryServer>): Promise<Awaited<ReturnType<typeof loadLessonHistoryServer>>> {
  return loadLessonHistoryFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof loadLessonHistoryServer>>>;
}

const loadLessonPanelsFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown(), z.unknown()]) }))
  .handler(({ data }) => loadLessonPanelsServer(...(data.args as Parameters<typeof loadLessonPanelsServer>)));

export async function loadLessonPanels(...args: Parameters<typeof loadLessonPanelsServer>): Promise<Awaited<ReturnType<typeof loadLessonPanelsServer>>> {
  return loadLessonPanelsFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof loadLessonPanelsServer>>>;
}

const createLessonFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => createLessonServer(...(data.args as Parameters<typeof createLessonServer>)));

export async function createLesson(...args: Parameters<typeof createLessonServer>): Promise<Awaited<ReturnType<typeof createLessonServer>>> {
  return createLessonFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof createLessonServer>>>;
}

const saveLessonFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => saveLessonServer(...(data.args as Parameters<typeof saveLessonServer>)));

export async function saveLesson(...args: Parameters<typeof saveLessonServer>): Promise<Awaited<ReturnType<typeof saveLessonServer>>> {
  return saveLessonFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof saveLessonServer>>>;
}

const changeLessonFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => changeLessonServer(...(data.args as Parameters<typeof changeLessonServer>)));

export async function changeLesson(...args: Parameters<typeof changeLessonServer>): Promise<Awaited<ReturnType<typeof changeLessonServer>>> {
  return changeLessonFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof changeLessonServer>>>;
}

const saveLessonVersionFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => saveLessonVersionServer(...(data.args as Parameters<typeof saveLessonVersionServer>)));

export async function saveLessonVersion(...args: Parameters<typeof saveLessonVersionServer>): Promise<Awaited<ReturnType<typeof saveLessonVersionServer>>> {
  return saveLessonVersionFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof saveLessonVersionServer>>>;
}

const publishLessonEditsFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => publishLessonEditsServer(...(data.args as Parameters<typeof publishLessonEditsServer>)));

export async function publishLessonEdits(...args: Parameters<typeof publishLessonEditsServer>): Promise<Awaited<ReturnType<typeof publishLessonEditsServer>>> {
  return publishLessonEditsFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof publishLessonEditsServer>>>;
}

const copyLessonFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => copyLessonServer(...(data.args as Parameters<typeof copyLessonServer>)));

export async function copyLesson(...args: Parameters<typeof copyLessonServer>): Promise<Awaited<ReturnType<typeof copyLessonServer>>> {
  return copyLessonFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof copyLessonServer>>>;
}

const assessmentOptionsFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.string(), z.unknown()]) }))
  .handler(({ data }) => assessmentOptionsServer(...(data.args as Parameters<typeof assessmentOptionsServer>)));

export async function assessmentOptions(...args: Parameters<typeof assessmentOptionsServer>): Promise<Awaited<ReturnType<typeof assessmentOptionsServer>>> {
  return assessmentOptionsFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof assessmentOptionsServer>>>;
}

const reuseMaterialFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => reuseMaterialServer(...(data.args as Parameters<typeof reuseMaterialServer>)));

export async function reuseMaterial(...args: Parameters<typeof reuseMaterialServer>): Promise<Awaited<ReturnType<typeof reuseMaterialServer>>> {
  return reuseMaterialFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof reuseMaterialServer>>>;
}

const createAttachedAssessmentFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => createAttachedAssessmentServer(...(data.args as Parameters<typeof createAttachedAssessmentServer>)));

export async function createAttachedAssessment(...args: Parameters<typeof createAttachedAssessmentServer>): Promise<Awaited<ReturnType<typeof createAttachedAssessmentServer>>> {
  return createAttachedAssessmentFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof createAttachedAssessmentServer>>>;
}

const loadLessonPublicationFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown(), z.unknown()]) }))
  .handler(({ data }) => loadLessonPublicationServer(...(data.args as Parameters<typeof loadLessonPublicationServer>)));

export async function loadLessonPublication(...args: Parameters<typeof loadLessonPublicationServer>): Promise<Awaited<ReturnType<typeof loadLessonPublicationServer>>> {
  return loadLessonPublicationFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof loadLessonPublicationServer>>>;
}

const scheduleLessonPublicationFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => scheduleLessonPublicationServer(...(data.args as Parameters<typeof scheduleLessonPublicationServer>)));

export async function scheduleLessonPublication(...args: Parameters<typeof scheduleLessonPublicationServer>): Promise<Awaited<ReturnType<typeof scheduleLessonPublicationServer>>> {
  return scheduleLessonPublicationFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof scheduleLessonPublicationServer>>>;
}

const cancelLessonPublicationFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => cancelLessonPublicationServer(...(data.args as Parameters<typeof cancelLessonPublicationServer>)));

export async function cancelLessonPublication(...args: Parameters<typeof cancelLessonPublicationServer>): Promise<Awaited<ReturnType<typeof cancelLessonPublicationServer>>> {
  return cancelLessonPublicationFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof cancelLessonPublicationServer>>>;
}
