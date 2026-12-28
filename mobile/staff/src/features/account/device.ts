import type { AccountDevice } from '../../app/shell.ts'
import type { Upload } from './api.ts'
import { deviceIdStore, nativePush, nativeTokens } from './pushNative.ts'

/**
 * Picture uploads through React Native's own `fetch`, which sends `{ uri, type, name }` form files from disk
 * (`expo/fetch`, used for JSON calls, does not). Aborts with the account scope or after 30 s.
 */
const upload: Upload = async (url, headers, form, signal) => {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, 30_000)
  try {
    const response = await globalThis.fetch(url, { method: 'POST', headers, body: form, credentials: 'omit', signal: controller.signal })
    return { status: response.status, text: await response.text() }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }
}

/** The device pieces of account settings for this build; push only when `expo-notifications` is compiled in. */
export function accountDevice(): AccountDevice {
  return {
    upload,
    push: nativePush.available() ? { tokens: nativeTokens, store: deviceIdStore, permission: nativePush.permission } : undefined,
  }
}
