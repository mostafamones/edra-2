import { useMemo } from 'react'
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { CenterState, Notice, SecondaryButton, Text } from '../../design/components.tsx'
import { DIVIDER } from '../../design/divider.ts'
import { useTheme } from '../../design/theme.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { RecordCard } from './RecordCard.tsx'
import { recordKey, type NormalizedRecord, type RecordRef } from './contract.ts'
import { mergeLinkedAndSearchRecords, type RecordSearchController } from './search.ts'

export type RecordPickerProps<T extends NormalizedRecord = NormalizedRecord> = Readonly<{
  controller: RecordSearchController<T>
  platform: Pick<SessionsPlatform, 'Header' | 'Icon'>
  title?: string
  selectedRefs?: readonly RecordRef[]
  /** Records linked to the current concern, prioritized at the top when matching the query. */
  linkedRecords?: readonly T[]
  /** When true, omits already-selected records instead of rendering them with a selected checkmark. */
  omitSelected?: boolean
  onSelect: (record: T) => void
  onBack: () => void
  bottomInset?: number
}>

export function RecordPicker<T extends NormalizedRecord = NormalizedRecord>({
  controller,
  platform,
  title = 'Attach record',
  selectedRefs,
  linkedRecords,
  omitSelected = false,
  onSelect,
  onBack,
  bottomInset = 0,
}: RecordPickerProps<T>) {
  const theme = useTheme()
  useModel(controller)

  const selectedKeys = useMemo(() => {
    const set = new Set<string>()
    if (selectedRefs) {
      for (const ref of selectedRefs) set.add(recordKey(ref))
    }
    return set
  }, [selectedRefs])

  const { items: displayItems, linkedKeys } = useMemo(() => {
    if (!omitSelected && (!linkedRecords || linkedRecords.length === 0)) {
      return { items: controller.items, linkedKeys: new Set<string>() as ReadonlySet<string> }
    }
    return mergeLinkedAndSearchRecords({
      linked: linkedRecords,
      searchItems: controller.items,
      query: controller.query,
      selectedRefs,
      omitSelected,
    })
  }, [linkedRecords, controller.items, controller.query, selectedRefs, omitSelected])

  return (
    <View style={[styles.root, { backgroundColor: theme.canvas }]}>
      <platform.Header
        title={title}
        leading={{ title: 'Back', icon: 'hugeicons-chevron-left', role: 'cancel', onPress: onBack }}
        search={{
          value: controller.query,
          onChange: (q) => controller.setQuery(q),
          placeholder: 'Search records',
          alwaysVisible: true,
        }}
      />

      {controller.kinds.length > 0 && (
        <View style={styles.chipsBar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsContent}
          >
            {controller.kinds.map((chip) => {
              const active = controller.kind === chip.key
              return (
                <Pressable
                  key={chip.key}
                  accessibilityRole="button"
                  accessibilityLabel={chip.label}
                  accessibilityState={{ selected: active }}
                  onPress={() => controller.setKind(chip.key)}
                  style={({ pressed }) => [
                    styles.chip,
                    {
                      backgroundColor: active ? theme.soft : theme.fill,
                      opacity: pressed ? 0.75 : 1,
                    },
                  ]}
                >
                  <Text
                    variant="callout"
                    color={active ? theme.accentText : theme.muted}
                    style={active ? styles.chipActiveText : undefined}
                  >
                    {chip.label}
                  </Text>
                </Pressable>
              )
            })}
          </ScrollView>
        </View>
      )}

      {(controller.state === 'loading' || controller.state === 'idle') && displayItems.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      ) : controller.state === 'failed' && displayItems.length === 0 ? (
        <CenterState
          icon="hugeicons-alert-02"
          title="Couldn't load records"
          detail={controller.error}
          primary={{ title: 'Retry', onPress: () => controller.retry() }}
          warn
        />
      ) : displayItems.length === 0 ? (
        <CenterState icon="hugeicons-file-02" title="No records found" />
      ) : (
        <FlatList
          data={displayItems}
          keyExtractor={(item) => recordKey(item)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(bottomInset, 16) + 16 },
          ]}
          ItemSeparatorComponent={() => (
            <View style={[styles.separatorWrap, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <View style={[DIVIDER, { backgroundColor: theme.border }]} />
            </View>
          )}
          ListHeaderComponent={
            controller.partialError || (controller.state === 'failed' && controller.error) ? (
              <View style={styles.noticeWrap}>
                <Notice
                  icon="alert-02"
                  tone="warning"
                  title={controller.partialError ?? controller.error ?? "Couldn't load all records"}
                  action="Retry"
                  onAction={() => controller.retry()}
                />
              </View>
            ) : controller.state === 'loading' ? (
              <View style={styles.loadingInline}>
                <ActivityIndicator size="small" />
              </View>
            ) : undefined
          }
          renderItem={({ item, index }) => {
            const first = index === 0
            const last = index === displayItems.length - 1
            return (
              <View
                style={[
                  styles.groupedItem,
                  { backgroundColor: theme.card, borderColor: theme.border },
                  first && styles.groupedFirst,
                  last && styles.groupedLast,
                ]}
              >
                <RecordCard
                  record={item}
                  platform={platform}
                  surface="grouped"
                  linked={linkedKeys.has(recordKey(item))}
                  selected={!omitSelected && selectedKeys.has(recordKey(item))}
                  onSelect={() => onSelect(item)}
                />
              </View>
            )
          }}
          ListFooterComponent={
            controller.loadMoreError ? (
              <View style={styles.footerWrap}>
                <Text variant="caption" color={theme.danger} style={styles.footerError}>
                  {controller.loadMoreError}
                </Text>
                <SecondaryButton title="Retry" onPress={() => controller.retry()} />
              </View>
            ) : controller.hasMore ? (
              <View style={styles.footerWrap}>
                <SecondaryButton
                  title={controller.state === 'loadingMore' ? 'Loading...' : 'Show more'}
                  disabled={controller.state === 'loadingMore'}
                  onPress={() => controller.loadMore()}
                />
              </View>
            ) : undefined
          }
        />
      )}
    </View>
  )
}

const BORDER_W = StyleSheet.hairlineWidth * 2

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  chipsBar: { paddingVertical: 8 },
  chipsContent: { paddingHorizontal: 16, gap: 8, alignItems: 'center' },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 22,
    justifyContent: 'center',
  },
  chipActiveText: { fontWeight: '600' },
  listContent: { paddingHorizontal: 16, paddingTop: 8 },
  noticeWrap: { paddingBottom: 10 },
  loadingInline: { paddingVertical: 8, alignItems: 'center' },
  groupedItem: {
    borderLeftWidth: BORDER_W,
    borderRightWidth: BORDER_W,
    overflow: 'hidden',
  },
  groupedFirst: {
    borderTopWidth: BORDER_W,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  groupedLast: {
    borderBottomWidth: BORDER_W,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  separatorWrap: {
    borderLeftWidth: BORDER_W,
    borderRightWidth: BORDER_W,
  },
  footerWrap: { paddingTop: 14, gap: 8, alignItems: 'center' },
  footerError: { textAlign: 'center' },
})
