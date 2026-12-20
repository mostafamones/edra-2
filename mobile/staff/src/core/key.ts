/**
 * A UUID v4 for an Idempotency-Key: the platform's `crypto.randomUUID` when present, otherwise random hex. Create
 * one per user action and reuse it on that action's retries.
 */
export function newKey(): string {
  const native = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto?.randomUUID
  if (native) return native.call((globalThis as { crypto?: unknown }).crypto)
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16))
  hex[12] = '4'
  hex[16] = ((Number.parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16)
  const s = hex.join('')
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`
}
