// The subset of the Worker runtime module this app uses (provided by workerd, not an npm package).
declare module "cloudflare:workers" {
  export interface AnalyticsEngineDataPoint {
    indexes?: string[];
    blobs?: (string | ArrayBuffer | ArrayBufferView | null)[];
    doubles?: number[];
  }
  export interface AnalyticsEngineDataset {
    writeDataPoint(event?: AnalyticsEngineDataPoint): void;
  }
  export interface CloudflareWorkerEnv {
    EDRA_ANALYTICS?: AnalyticsEngineDataset;
  }
  /** Extends the current invocation for background work (up to 30 s after the response). */
  export function waitUntil(promise: Promise<unknown>): void;
  export const env: CloudflareWorkerEnv;
}
