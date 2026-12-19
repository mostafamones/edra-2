import { requireOptionalNativeModule } from 'expo-modules-core'

/**
 * Copies a private value (such as a parent report link) on an explicit action, marked sensitive on Android 13+ so
 * it is not previewed. Null when this build has no clipboard module (an older development client).
 */
export async function copySensitive(text: string): Promise<boolean | null> {
  if (!requireOptionalNativeModule('ExpoClipboard')) return null
  const { setStringAsync } = await import('expo-clipboard')
  return setStringAsync(text, { android: { isSensitive: true } })
}

export const clipboardAvailable = () => !!requireOptionalNativeModule('ExpoClipboard')
