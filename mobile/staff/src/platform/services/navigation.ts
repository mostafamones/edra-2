import { getItem, setItem } from 'expo-secure-store'
import type { AppServices } from '../../app/contract.ts'

// A device preference (not a credential), kept with the app's other small SecureStore values.
const KEY = 'edra.navigation'

/** Settings-style device choice of the pinned destinations and menu order; the shell validates what it reads. */
export const navigation: AppServices['navigation'] = {
  read() {
    try {
      return getItem(KEY)
    } catch {
      return null
    }
  },
  save(value) {
    try {
      setItem(KEY, value)
    } catch {
      // The choice still applies for this launch.
    }
  },
}
