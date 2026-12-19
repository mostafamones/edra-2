import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/academic-notes")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/modules/notes/student-v1")).studentAcademicNotes.GET(request),
      OPTIONS: async ({ request }) => (await import("@/modules/notes/student-v1")).studentAcademicNotes.OPTIONS(request),
      ANY: ({ request }) =>
        new Response(null, {
          status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400,
        }),
    },
  },
});
