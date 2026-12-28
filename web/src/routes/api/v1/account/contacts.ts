import { createFileRoute } from "@tanstack/react-router";

const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];

export const Route = createFileRoute("/api/v1/account/contacts")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/account/v1")).accountContacts.GET(request),
      POST: async ({ request }) => (await import("@/modules/account/v1")).accountContacts.POST(request),
      OPTIONS: async ({ request }) => (await import("@/modules/account/v1")).accountContacts.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: METHODS.includes(request.method) ? 405 : 400 }),
    },
  },
});
