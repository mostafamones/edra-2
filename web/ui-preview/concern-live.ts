// Concern channels fixture: always connected, nobody typing. Sends update the thread through their own results.
const reconnect = () => {};
export const useConcernLive = () => ({ status: "live" as const, typers: [] as string[], reconnect });
export const useConcernInboxLive = () => ({ status: "live" as const });
