export type IssueReport = {
  created_at: string;
  route: string;
  source: string;
  message: string | null;
  client_error: string | null;
  server_error: string | null;
  online: boolean | null;
};

const INSTRUCTIONS = `Instructions:
- Investigate before changing anything. First decide whether this is a defect in Edra's code, schema or configuration.
- Do not change code if the cause could be a connection or environment problem rather than the app: the browser was offline, "Failed to fetch"/"NetworkError"/"Load failed", timeouts, aborted requests, 502/503/504 or other gateway errors, a Supabase, Cloudflare or provider outage, an expired or signed-out session, rate limiting, or the user's own device, browser, extensions or clock.
- In that case, reply with your assessment and what the user can try. Do not add retries, workarounds or defensive code for it.
- Fix only when the evidence points to Edra itself, and follow the repository AGENTS.md. If the evidence is insufficient, say what is missing instead of guessing.`;

/** Plain-text report for pasting into a coding agent. */
export function issueReportPrompt(report: IssueReport) {
  const online = report.online === null ? "unknown" : report.online ? "yes" : "no";
  return [
    "An Edra user reported this error from an in-app alert.",
    "",
    `Reported at: ${report.created_at}`,
    `Route: ${report.route}`,
    `Alert source: ${report.source}`,
    `Browser online: ${online}`,
    `Alert text: ${report.message || "not captured"}`,
    `Browser error: ${report.client_error || "not captured"}`,
    "Server error:",
    report.server_error || "not captured",
    "",
    INSTRUCTIONS,
  ].join("\n");
}
