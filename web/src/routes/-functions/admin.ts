import { createServerFn } from "@tanstack/react-start";

export const loadAdminShell = createServerFn({ method: "GET" })
  .validator((publicPath: string) => {
    if (typeof publicPath !== "string") throw new Error("Invalid path");
    return publicPath;
  })
  .handler(async ({ data }) => (await import("@/modules/admin/auth.server")).loadAdminShellServer(data));
