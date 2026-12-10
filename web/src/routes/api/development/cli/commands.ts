import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/development/cli/commands")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/lib/api/adapters/development/cli/handler.server")).cliCatalogueGet(request),
      POST: async ({ request }) => (await import("@/lib/api/adapters/development/cli/handler.server")).cliCommandsPost(request),
      OPTIONS: () => new Response(null, { status: 204, headers: { Allow: "GET, HEAD, OPTIONS, POST" } }),
      ANY: ({ request }) => new Response(null, { status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400 }),
    },
  },
});
