import { createFileRoute } from "@tanstack/react-router";

const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];

export const Route = createFileRoute("/api/v1/student/account/contacts")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/account/v1")).studentAccountContacts.GET(request),
      POST: async ({ request }) => (await import("@/modules/account/v1")).studentAccountContacts.POST(request),
      OPTIONS: async ({ request }) => (await import("@/modules/account/v1")).studentAccountContacts.OPTIONS(request),
      ANY: ({ request }) => new Response(null, { status: METHODS.includes(request.method) ? 405 : 400 }),
    },
  },
});
