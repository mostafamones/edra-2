import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/student/academic-notes/$noteId")({
  server: {
    handlers: {
      GET: async ({ request, params }) => (await import("@/modules/notes/student-v1")).studentAcademicNoteDetail.GET(request, params),
      OPTIONS: async ({ request }) => (await import("@/modules/notes/student-v1")).studentAcademicNoteDetail.OPTIONS(request),
      ANY: ({ request }) =>
        new Response(null, {
          status: ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? 405 : 400,
        }),
    },
  },
});
