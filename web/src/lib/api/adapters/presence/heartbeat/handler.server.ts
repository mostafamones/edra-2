import "@tanstack/react-start/server-only";
import { z } from "zod";
import { platformOrigin, ROUTE_HEADER } from "@/lib/routing";
import { setTelemetryAcademyId } from "@/lib/server/request";
import { cookieAuthority } from "@/lib/supabase/authority";

const bodySchema = z.object({
  surface: z.enum(["staff", "student"]),
  academyId: z.guid().nullable().optional(),
}).strict();

const headers = { "Cache-Control": "private, no-store" };

export async function heartbeatPost(request: Request): Promise<Response> {
  const surfaceHeader = request.headers.get(ROUTE_HEADER);
  const expectedPlatform = surfaceHeader === "staff" || surfaceHeader === "student" ? surfaceHeader : null;
  if (!expectedPlatform) return Response.json({ ok: false }, { status: 403, headers });
  if (
    request.headers.get("origin") !== platformOrigin(expectedPlatform)
    || request.headers.get("sec-fetch-site") === "cross-site"
    || request.headers.has("authorization")
  ) {
    return Response.json({ ok: false }, { status: 403, headers });
  }
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") {
    return Response.json({ ok: false }, { status: 400, headers });
  }

  const reader = request.body?.getReader();
  if (!reader) return Response.json({ ok: false }, { status: 400, headers });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1024) {
        await reader.cancel();
        return Response.json({ ok: false }, { status: 413, headers });
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    const parsed = bodySchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    if (!parsed.success || parsed.data.surface !== expectedPlatform) {
      return Response.json({ ok: false }, { status: 400, headers });
    }
    const authority = await cookieAuthority();
    if (!authority) return Response.json({ ok: false }, { status: 401, headers });

    const academyId = parsed.data.academyId ?? undefined;
    const { error } = await authority.db.rpc("record_web_presence", {
      p_surface: parsed.data.surface,
      p_academy_id: academyId,
    });
    if (error) {
      const status = error.message.includes("forbidden") ? 403 : 400;
      return Response.json({ ok: false }, { status, headers });
    }
    if (academyId) setTelemetryAcademyId(academyId);
    return new Response(null, { status: 204, headers });
  } catch {
    return Response.json({ ok: false }, { status: 400, headers });
  }
}
