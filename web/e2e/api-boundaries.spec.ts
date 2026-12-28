import { expect, test } from "@playwright/test";

const port = process.env.EDRA_E2E_PORT ?? "3100";
const api = `http://app.edra.localhost:${port}`;

const anonymousRoutes: Array<[string, number]> = [
  ["/api/v1/student/home", 401],
  ["/api/v1/student/lessons", 401],
  ["/api/v1/student/academies", 401],
  ["/api/v1/student/results", 401],
  ["/api/v1/student/attendance", 401],
  ["/api/v1/student/notifications", 401],
  ["/api/v1/student/account", 401],
  ["/api/v1/student/ids", 401],
  ["/api/v1/student/setup", 401],
  ["/api/v1/academies/00000000-0000-4000-8000-0000000000a1/students", 401],
  ["/api/v1/academies/00000000-0000-4000-8000-0000000000a1/schedules", 401],
  ["/api/v1/academies/00000000-0000-4000-8000-0000000000a1/concerns", 401],
  ["/api/students", 403],
  ["/api/sessions", 401],
];

for (const [path, expectedStatus] of anonymousRoutes) {
  test(`rejects anonymous access to ${path}`, async ({ request }) => {
    const response = await request.get(`${api}${path}`, { maxRedirects: 0 });
    expect(response.status(), `${path} must require authentication`).toBe(
      expectedStatus,
    );
  });
}

const methodCases: Array<[string, string, number]> = [
  ["post", "/api/v1/student/account/password", 401],
  ["post", "/api/v1/student/notifications/read-all", 401],
  ["post", "/api/v1/student/attendance", 401],
  ["post", "/api/v1/student/setup/level", 401],
  ["post", "/api/v1/student/setup/parent-codes", 401],
  ["patch", "/api/v1/student/account", 401],
  [
    "post",
    "/api/v1/academies/00000000-0000-4000-8000-0000000000a1/students",
    401,
  ],
  [
    "post",
    "/api/v1/academies/00000000-0000-4000-8000-0000000000a1/groups",
    401,
  ],
  [
    "post",
    "/api/v1/academies/00000000-0000-4000-8000-0000000000a1/schedules",
    401,
  ],
  [
    "post",
    "/api/v1/academies/00000000-0000-4000-8000-0000000000a1/announcements",
    401,
  ],
  [
    "post",
    "/api/v1/academies/00000000-0000-4000-8000-0000000000a1/concerns",
    401,
  ],
  ["delete", "/api/v1/student/account", 401],
];
for (const [method, path, status] of methodCases) {
  test(`rejects anonymous ${method.toUpperCase()} ${path}`, async ({
    request,
  }) => {
    const response = await request.fetch(`${api}${path}`, {
      method,
      data: {},
      maxRedirects: 0,
    });
    // Unsupported methods are rejected before authentication by some route
    // handlers. Both responses enforce that the anonymous request is denied.
    expect([status, 405]).toContain(response.status());
  });
}
