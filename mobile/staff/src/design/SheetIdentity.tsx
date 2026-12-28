import { useContext, useLayoutEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import { SheetBarContext, SheetSubtitleContext } from '../platform/chrome/sheetTypes.ts'
import { Text } from './components.tsx'
import { linkedRecordLine } from './identity.ts'
import { useTheme } from './theme.ts'

/**
 * The record a sheet belongs to. In an iOS 26 page sheet it is the bar's system subtitle under the title; elsewhere
 * (Android, earlier iOS, covers) it is centred at the top of the content. Renders nothing when the name is already
 * part of the title.
 */
export function SheetIdentity({ title, name, detail }: { title: string; name: string | null | undefined; detail?: string | null }) {
  const theme = useTheme()
  const line = linkedRecordLine(title, name)
  const inBar = !!useContext(SheetBarContext)
  const setSubtitle = useContext(SheetSubtitleContext)
  const subtitle = inBar && setSubtitle ? [line, detail].filter(Boolean).join(' · ') || undefined : undefined
  useLayoutEffect(() => {
    if (!inBar || !setSubtitle) return
    setSubtitle(subtitle)
    return () => setSubtitle(undefined)
  }, [inBar, setSubtitle, subtitle])
  if (inBar && setSubtitle) return null
  if (!line && !detail) return null
  return (
    <View style={styles.identity} accessible accessibilityLabel={[line, detail].filter(Boolean).join(', ')}>
      {line && <Text variant="small" color={theme.muted} style={styles.center}>{line}</Text>}
      {!!detail && <Text variant="caption" color={theme.muted} style={styles.center}>{detail}</Text>}
    </View>
  )
}

const styles = StyleSheet.create({
  identity: { alignItems: 'center', gap: 2, paddingHorizontal: 24 },
  center: { textAlign: 'center' },
})
