import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import {
  createConcern as createConcernServer,
  startDirectConcern as startDirectConcernServer,
  sendConcernMessage as sendConcernMessageServer,
  editConcernMessage as editConcernMessageServer,
  deleteConcernMessage as deleteConcernMessageServer,
  setConcernReaction as setConcernReactionServer,
  markConcernRead as markConcernReadServer,
  addConcernParticipants as addConcernParticipantsServer,
  removeConcernParticipant as removeConcernParticipantServer,
  settleConcern as settleConcernServer,
  reopenConcern as reopenConcernServer,
  renameConcern as renameConcernServer,
  recoverConcern as recoverConcernServer,
  setConcernMuted as setConcernMutedServer,
  linkConcernEntity as linkConcernEntityServer,
  unlinkConcernEntity as unlinkConcernEntityServer,
  updateConcernLinks as updateConcernLinksServer,
} from "./actions.server";

const createConcernFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => createConcernServer(...(data.args as Parameters<typeof createConcernServer>)));

export async function createConcern(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof createConcernServer>>> {
  return createConcernFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof createConcernServer>>>;
}

const startDirectConcernFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => startDirectConcernServer(...(data.args as Parameters<typeof startDirectConcernServer>)));

export async function startDirectConcern(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof startDirectConcernServer>>> {
  return startDirectConcernFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof startDirectConcernServer>>>;
}

const sendConcernMessageFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => sendConcernMessageServer(...(data.args as Parameters<typeof sendConcernMessageServer>)));

export async function sendConcernMessage(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof sendConcernMessageServer>>> {
  return sendConcernMessageFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof sendConcernMessageServer>>>;
}

const editConcernMessageFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => editConcernMessageServer(...(data.args as Parameters<typeof editConcernMessageServer>)));

export async function editConcernMessage(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof editConcernMessageServer>>> {
  return editConcernMessageFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof editConcernMessageServer>>>;
}

const deleteConcernMessageFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => deleteConcernMessageServer(...(data.args as Parameters<typeof deleteConcernMessageServer>)));

export async function deleteConcernMessage(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof deleteConcernMessageServer>>> {
  return deleteConcernMessageFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof deleteConcernMessageServer>>>;
}

const setConcernReactionFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => setConcernReactionServer(...(data.args as Parameters<typeof setConcernReactionServer>)));

export async function setConcernReaction(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof setConcernReactionServer>>> {
  return setConcernReactionFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof setConcernReactionServer>>>;
}

const markConcernReadFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => markConcernReadServer(...(data.args as Parameters<typeof markConcernReadServer>)));

export async function markConcernRead(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof markConcernReadServer>>> {
  return markConcernReadFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof markConcernReadServer>>>;
}

const addConcernParticipantsFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => addConcernParticipantsServer(...(data.args as Parameters<typeof addConcernParticipantsServer>)));

export async function addConcernParticipants(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof addConcernParticipantsServer>>> {
  return addConcernParticipantsFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof addConcernParticipantsServer>>>;
}

const removeConcernParticipantFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => removeConcernParticipantServer(...(data.args as Parameters<typeof removeConcernParticipantServer>)));

export async function removeConcernParticipant(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof removeConcernParticipantServer>>> {
  return removeConcernParticipantFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof removeConcernParticipantServer>>>;
}

const settleConcernFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => settleConcernServer(...(data.args as Parameters<typeof settleConcernServer>)));

export async function settleConcern(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof settleConcernServer>>> {
  return settleConcernFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof settleConcernServer>>>;
}

const reopenConcernFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => reopenConcernServer(...(data.args as Parameters<typeof reopenConcernServer>)));

export async function reopenConcern(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof reopenConcernServer>>> {
  return reopenConcernFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof reopenConcernServer>>>;
}

const renameConcernFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => renameConcernServer(...(data.args as Parameters<typeof renameConcernServer>)));

export async function renameConcern(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof renameConcernServer>>> {
  return renameConcernFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof renameConcernServer>>>;
}

const recoverConcernFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => recoverConcernServer(...(data.args as Parameters<typeof recoverConcernServer>)));

export async function recoverConcern(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof recoverConcernServer>>> {
  return recoverConcernFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof recoverConcernServer>>>;
}

const setConcernMutedFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => setConcernMutedServer(...(data.args as Parameters<typeof setConcernMutedServer>)));

export async function setConcernMuted(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof setConcernMutedServer>>> {
  return setConcernMutedFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof setConcernMutedServer>>>;
}

const linkConcernEntityFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => linkConcernEntityServer(...(data.args as Parameters<typeof linkConcernEntityServer>)));

export async function linkConcernEntity(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof linkConcernEntityServer>>> {
  return linkConcernEntityFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof linkConcernEntityServer>>>;
}

const unlinkConcernEntityFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => unlinkConcernEntityServer(...(data.args as Parameters<typeof unlinkConcernEntityServer>)));

export async function unlinkConcernEntity(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof unlinkConcernEntityServer>>> {
  return unlinkConcernEntityFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof unlinkConcernEntityServer>>>;
}

const updateConcernLinksFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ args: z.tuple([z.unknown()]) }))
  .handler(({ data }) => updateConcernLinksServer(...(data.args as Parameters<typeof updateConcernLinksServer>)));

export async function updateConcernLinks(...args: [value: unknown]): Promise<Awaited<ReturnType<typeof updateConcernLinksServer>>> {
  return updateConcernLinksFn({ data: { args } }) as Promise<Awaited<ReturnType<typeof updateConcernLinksServer>>>;
}
