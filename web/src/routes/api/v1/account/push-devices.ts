import { createFileRoute } from "@tanstack/react-router";

const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];

export const Route = createFileRoute("/api/v1/account/push-devices")({
  server: {
    handlers: {
      POST: async ({ request }) => (await import("@/modules/notifications/staff-v1")).accountPushDevices.POST(request),
      DELETE: async ({ request }) => (await import("@/modules/notifications/staff-v1")).accountPushDevices.DELETE(request),
      OPTIONS: async ({ request }) => (await import("@/modules/notifications/staff-v1")).accountPushDevices.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: METHODS.includes(request.method) ? 405 : 400 }),
    },
  },
});
