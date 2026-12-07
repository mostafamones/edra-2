import { createFileRoute } from "@tanstack/react-router";
import { platformOrigin } from "@/lib/routing";
import { isReportToken } from "@/modules/family";

// The short link is accepted on any host and moves the secret into the fragment on the student host.
const target = (token: string) => `${platformOrigin("student")}/report${isReportToken(token) ? `#${token}` : ""}`;
const headers = (token: string) => ({ location: target(token), "cache-control": "private, no-store", "referrer-policy": "no-referrer", "x-robots-tag": "noindex, nofollow" });

export const Route = createFileRoute("/report/$token")({
  server: {
    handlers: {
      GET: ({ params }) => new Response(null, { status: 302, headers: headers(params.token) }),
      HEAD: ({ params }) => new Response(null, { status: 302, headers: headers(params.token) }),
    },
  },
});
