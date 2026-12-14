import { StyleSheet } from 'react-native'
import { FONTS } from './fonts.ts'

/**
 * The approved hybrid type scale (type.html): Poppins SemiBold for page titles and big numbers, Poppins Medium for
 * section headings, Figtree for body, names, custom buttons and fields. Natural tracking (no letterSpacing).
 * Native navigation, menus, alerts and pickers keep the system font. Sizes scale with Dynamic Type / font scale.
 */
export const type = StyleSheet.create({
  pageTitle: { fontFamily: FONTS.pageTitle, fontSize: 28, lineHeight: 36 },
  number: { fontFamily: FONTS.pageTitle, fontSize: 30, lineHeight: 38, fontVariant: ['tabular-nums'] },
  section: { fontFamily: FONTS.heading, fontSize: 18, lineHeight: 24, includeFontPadding: false },
  cardTitle: { fontFamily: FONTS.pageTitle, fontSize: 16, lineHeight: 22 },
  title: { fontFamily: FONTS.bodySemibold, fontSize: 16, lineHeight: 21 },
  body: { fontFamily: FONTS.body, fontSize: 16, lineHeight: 22 },
  button: { fontFamily: FONTS.bodySemibold, fontSize: 16, lineHeight: 21 },
  callout: { fontFamily: FONTS.bodyMedium, fontSize: 15, lineHeight: 20 },
  small: { fontFamily: FONTS.body, fontSize: 14, lineHeight: 19 },
  caption: { fontFamily: FONTS.body, fontSize: 13, lineHeight: 17 },
  label: { fontFamily: FONTS.bodyMedium, fontSize: 12, lineHeight: 16 },
  field: { fontFamily: FONTS.body, fontSize: 16 },
})

export type TypeVariant = keyof typeof type
