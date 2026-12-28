import { requireOptionalNativeModule } from 'expo-modules-core'

const fs = () => require('expo-file-system/legacy') as typeof import('expo-file-system/legacy')
const sharing = () => require('expo-sharing') as typeof import('expo-sharing')

/** Whether this build can write a private file and hand it to the system share sheet. */
export const csvShareAvailable = () => !!requireOptionalNativeModule('FileSystem') && !!requireOptionalNativeModule('ExpoSharing')

/**
 * Writes `csv` to a private cache file and opens the share sheet for it; the file is deleted afterwards. The contents
 * may be credentials (coupon codes): they are never logged. Resolves false when the sheet could not open.
 */
export async function shareCsv(name: string, csv: string): Promise<boolean> {
  const cache = fs().cacheDirectory
  if (!cache) return false
  const uri = `${cache}${name.replace(/[^\w.-]+/g, '-')}`
  try {
    await fs().writeAsStringAsync(uri, csv)
    await sharing().shareAsync(uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: name })
    return true
  } catch {
    return false
  } finally {
    void fs().deleteAsync(uri, { idempotent: true }).catch(() => {})
  }
}
