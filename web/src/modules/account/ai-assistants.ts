import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { disconnectAiAssistant as disconnectServer, loadAiAssistants as loadServer } from "./ai-assistants.server";

const loadFn = createServerFn({ method: "POST" }).handler(() => loadServer());
const disconnectFn = createServerFn({ method: "POST", strict: false })
  .validator(z.object({ id: z.unknown() }))
  .handler(({ data }) => disconnectServer(data.id));

export async function loadAiAssistants(): Promise<Awaited<ReturnType<typeof loadServer>>> { return loadFn(); }
export async function disconnectAiAssistant(id: string): Promise<Awaited<ReturnType<typeof disconnectServer>>> { return disconnectFn({ data: { id } }); }
export type { AiAssistants, AiConnection } from "./ai-assistants.server";
