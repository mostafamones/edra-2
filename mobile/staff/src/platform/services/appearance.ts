import { Appearance } from 'react-native'
import { getItem, setItem } from 'expo-secure-store'
import type { AppearanceChoice, AppServices } from '../../app/contract.ts'

// A device preference (not a credential), kept with the app's other small SecureStore values.
const KEY = 'edra.appearance'

const read = (): AppearanceChoice => {
  try {
    const value = getItem(KEY)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}

const apply = (choice: AppearanceChoice) => Appearance.setColorScheme(choice === 'system' ? 'unspecified' : choice)

/** Applies the stored choice; call once before the first render so the app never flashes the other scheme. */
export function restoreAppearance() {
  apply(read())
}

/** Settings' Appearance choice: System follows the device; Light and Dark override it for Edra only. */
export const appearance: AppServices['appearance'] = {
  read,
  choose(choice) {
    apply(choice)
    try {
      setItem(KEY, choice)
    } catch {
      // The choice still applies for this launch.
    }
  },
}
