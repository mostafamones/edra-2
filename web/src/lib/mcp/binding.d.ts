declare module "cloudflare:workers" {
  export interface CloudflareWorkerEnv {
    EDRA_MCP_GRANTS?: import("./grants").GrantNamespace;
  }
}
