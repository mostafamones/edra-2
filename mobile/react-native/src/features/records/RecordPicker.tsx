import { useMemo } from 'react'
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { CenterState, SecondaryButton, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { RecordCard } from './RecordCard.tsx'
import { recordKey, type NormalizedRecord, type RecordRef } from './contract.ts'
import type { RecordSearchController } from './search.ts'

export type RecordPickerProps<T extends NormalizedRecord = NormalizedRecord> = Readonly<{
  controller: RecordSearchController<T>
  platform: SessionsPlatform
  title?: string
  selectedRefs?: readonly RecordRef[]
  onSelect: (record: T) => void
  onBack: () => void
  bottomInset?: number
}>

export function RecordPicker<T extends NormalizedRecord = NormalizedRecord>({
  controller,
  platform,
  title = 'Attach record',
  selectedRefs,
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

      {controller.state === 'loading' || controller.state === 'idle' ? (
        <View style={styles.center}>
          <ActivityIndicator />
        </View>
      ) : controller.state === 'failed' && controller.items.length === 0 ? (
        <CenterState
          icon="hugeicons-alert-02"
          title="Couldn't load records"
          detail={controller.error}
          primary={{ title: 'Retry', onPress: () => controller.retry() }}
          warn
        />
      ) : controller.items.length === 0 ? (
        <CenterState icon="hugeicons-file-02" title="No records found" />
      ) : (
        <FlatList
          data={controller.items}
          keyExtractor={(item) => recordKey(item)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(bottomInset, 16) + 16 },
          ]}
          ItemSeparatorComponent={RowGap}
          renderItem={({ item }) => (
            <RecordCard
              record={item}
              platform={platform}
              selected={selectedKeys.has(recordKey(item))}
              onSelect={() => onSelect(item)}
            />
          )}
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

function RowGap() {
  return <View style={styles.rowGap} />
}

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
  rowGap: { height: 8 },
  footerWrap: { paddingTop: 14, gap: 8, alignItems: 'center' },
  footerError: { textAlign: 'center' },
})
