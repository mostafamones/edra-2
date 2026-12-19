import { useEffect, useState } from 'react'

/**
 * The bundled brand fonts (assets/fonts, SIL OFL). One family name per weight so Android never synthesizes a
 * weight; never combine these with `fontWeight`. The system font stays the fallback for missing glyphs (Arabic).
 */
export const FONTS = {
  pageTitle: 'Poppins-SemiBold',
  heading: 'Poppins-Medium',
  body: 'Figtree-Regular',
  bodyMedium: 'Figtree-Medium',
  bodySemibold: 'Figtree-SemiBold',
} as const

/** Asset modules by family name, for expo-font. */
export function fontSources(): Record<string, number> {
  return {
    'Poppins-SemiBold': require('../../assets/fonts/Poppins-SemiBold.ttf'),
    'Poppins-Medium': require('../../assets/fonts/Poppins-Medium.ttf'),
    'Figtree-Regular': require('../../assets/fonts/Figtree-Regular.ttf'),
    'Figtree-Medium': require('../../assets/fonts/Figtree-Medium.ttf'),
    'Figtree-SemiBold': require('../../assets/fonts/Figtree-SemiBold.ttf'),
  }
}

let loaded = false
let pending: Promise<void> | null = null

/**
 * Loads the fonts once per process. Resolves true when ready or after `timeoutMs`, so a font failure never blocks
 * launch: text then renders in the system font.
 */
export function useBrandFonts(timeoutMs = 1500): boolean {
  const [ready, setReady] = useState(loaded)
  useEffect(() => {
    if (loaded) return
    let live = true
    const timer = setTimeout(() => live && setReady(true), timeoutMs)
    pending ??= import('expo-font')
      .then((Font) => Font.loadAsync(fontSources()))
      .then(() => void (loaded = true))
      .catch(() => {})
    void pending.then(() => live && setReady(true))
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [timeoutMs])
  return ready
}

/**
 * The bundled face for a CSS weight within the variant's family: Poppins variants (titles, numbers, headings) stay
 * Poppins (Medium or SemiBold); everything else maps to Figtree.
 */
export function faceFor(weight: string | number | undefined, family?: string): string {
  const value = typeof weight === 'number' ? weight : weight === 'bold' ? 700 : weight === 'normal' || weight === undefined ? 400 : Number(weight)
  if (family?.startsWith('Poppins')) return value >= 600 ? FONTS.pageTitle : FONTS.heading
  return value >= 600 ? FONTS.bodySemibold : value >= 500 ? FONTS.bodyMedium : FONTS.body
}
