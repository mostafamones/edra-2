import { useEffect, useState } from 'react'
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { AcademyContext } from '../sessions/port.ts'
import { useDebounced, useModel } from '../sessions/screens/hooks.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import { shortDay } from '../students/format.ts'
import { Badge } from '../students/ui.tsx'
import type { TeachingDeps } from '../teaching/models.ts'
import { Empty, NewButton, Pending, SearchField, SectionTitle } from '../teaching/ui.tsx'
import type { CouponBatchRef } from '../students/navigation.ts'
import type { CouponBatch, CouponType } from './contract.ts'
import { couponEvents, CouponsModel, DEFAULT_BATCH_FILTER, type GeneratedBatch } from './models.ts'
import { batchCounts, batchTitle, prefixTabs, typeKey } from './present.ts'
import { GenerateSheet, TypeSheet, type TypeEdit } from './sheets.tsx'
import { FilterPills, GroupedRow, PendingNotice, styles as rows, type CouponsPlatform } from './ui.tsx'

type Presented = { kind: 'generate' } | { kind: 'type'; edit: TypeEdit } | null

/**
 * The academy's Coupons (the web Coupons page without printing), opened from the Students menu: the open year's types
 * (managers create, rename, re-prefix and delete them) and the academy-wide batches, searched by type or code and
 * filtered by prefix. Generate creates a batch and opens it. Mounted per academy selection.
 */
export function CouponsScreen({ context, deps, timeZone, platform, onOpenBatch }: {
  context: AcademyContext; deps: TeachingDeps; timeZone: string | null; platform: CouponsPlatform
  onOpenBatch: (batch: CouponBatchRef) => void
}) {
  const theme = useTheme()
  const [model] = useState(() => new CouponsModel(context, deps))
  useModel(model)
  useEffect(() => void model.load(), [model])
  useEffect(() => couponEvents.subscribe(() => void model.loadBatches()), [model])
  const [search, setSearch] = useState('')
  const [presented, setPresented] = useState<Presented>(null)
  const [message, setMessage] = useState<string | null>(null)
  useDebounced(search, search ? 300 : 0, () => {
    if (model.typesState.kind !== 'loaded' && !model.types) return
    if (search.trim() !== model.filter.search) void model.loadBatches({ ...model.filter, search: search.trim() })
  })
  const refresh = useRefresh(() => model.load())
  const bottom = platform.useBottomInset()
  const types = model.types?.types ?? []
  const year = model.types?.year ?? null
  const manager = model.manager
  const tabs = prefixTabs(types)
  const filtered = !!model.filter.search || !!model.filter.prefix
  // A type pending in the sheet keeps the sheet's own Retry; the list shows other unconfirmed type changes.
  const pending = model.pending && !presented ? model.pending : null

  // A generation answered from the sheet or from the list's Retry opens its batch the same way. The model has already
  // cleared the filters and started the one refresh.
  const opened = (batch: GeneratedBatch) => {
    setPresented(null)
    setSearch('')
    onOpenBatch({ id: batch.batch_id, typeName: batch.type_name, prefix: batch.prefix })
  }
  // Native row menus (as Teaching's entry rows): a menu closes before its item runs, so the sheet or alert it opens
  // is never presented from a dismissing dialog.
  const typeMenu = (type: CouponType) => [
    ...(type.id ? [{ key: 'rename', title: 'Rename', onPress: () => setPresented({ kind: 'type', edit: { mode: 'rename', type } }) }] : []),
    { key: 'prefix', title: 'Change prefix', onPress: () => setPresented({ kind: 'type', edit: { mode: 'prefix', type } }) },
    ...(type.id && !type.is_default ? [{ key: 'delete', title: 'Delete type', destructive: true, onPress: () => remove(type) }] : []),
  ]
  const remove = (type: CouponType) => platform.present({
    style: 'alert',
    title: `Delete ${type.name}?`,
    message: 'Issued coupons stay in history. No new coupons can be generated for this type.',
    actions: [
      { title: 'Cancel', role: 'cancel' },
      {
        title: 'Delete type', role: 'destructive', onPress: async () => {
          setMessage(null)
          const outcome = await model.deleteType(type)
          if (outcome && !outcome.ok && !outcome.uncertain) setMessage(outcome.message)
        },
      },
    ],
  })
  const retry = async () => {
    setMessage(null)
    const generation = model.pending?.kind === 'generate'
    const outcome = await model.retry()
    if (!outcome) return
    if (outcome.ok) {
      if (generation) opened(outcome.value as GeneratedBatch)
    } else if (!outcome.uncertain) setMessage(outcome.message)
  }

  let typesBody
  if (model.typesState.kind === 'failed' && !model.types) typesBody = <Empty text={model.typesState.message} action="Retry" onAction={() => void model.load()} />
  else if (!model.types) typesBody = <Pending label="Loading coupon types" />
  else if (!year) typesBody = <Notice icon="alert-02" title="No open academic year" />
  else {
    typesBody = (
      <View>
        {types.map((t, i) => (
          <GroupedRow key={typeKey(t)} first={i === 0} last={i === types.length - 1} label={[t.name, t.prefix, t.is_default ? 'Default' : null].filter(Boolean).join(', ')}
            trailing={manager ? (
              <platform.Menu items={typeMenu(t)} accessibilityLabel={`Actions for ${t.name}`} disabled={model.busy} style={rows.menu}>
                <FeatureIcon name="more-horizontal" size={20} color={theme.muted} />
              </platform.Menu>
            ) : undefined}>
            <View style={rows.text}>
              <Text variant="title" numberOfLines={2}>{t.name}</Text>
              <Text variant="small" color={theme.muted}>{t.prefix}</Text>
            </View>
            {t.is_default && <Badge text="Default" tone="muted" />}
          </GroupedRow>
        ))}
        {!types.length && <Empty text="No coupon types" />}
      </View>
    )
  }

  const header = (
    <View style={styles.header}>
      {model.typesState.kind === 'failed' && model.types && <Notice icon="wifi-off-01" title="Couldn't refresh coupons" detail={model.typesState.message} action="Retry" onAction={() => void model.load()} />}
      {pending && <PendingNotice pending={pending} busy={model.busy} onRetry={() => void retry()} onDiscard={() => model.discardPending()} />}
      {message && <Notice icon="alert-02" tone="warning" title={message} />}
      <SectionTitle gap={12} title="Coupon types" trailing={manager && year ? <NewButton label="New type" onPress={() => setPresented({ kind: 'type', edit: { mode: 'create' } })} /> : undefined} />
      {typesBody}
      {model.types && (
        <>
          <SectionTitle gap={12} title="Batches" />
          <SearchField value={search} onChange={setSearch} label="Search coupons" />
          {tabs.length > 0 && (
            <FilterPills items={[{ key: 'all', title: 'All' }, ...tabs.map((t) => ({ key: t, title: t }))]} value={model.filter.prefix ?? 'all'}
              onChange={(key) => void model.loadBatches({ ...model.filter, prefix: key === 'all' ? null : key })} />
          )}
          {model.batchesState.kind === 'failed' && model.batches.length > 0 && (
            <Notice icon="wifi-off-01" title="Couldn't refresh batches" detail={model.batchesState.message} action="Retry" onAction={() => void model.loadBatches()} />
          )}
        </>
      )}
    </View>
  )

  let empty
  if (!model.types) empty = undefined
  else if (model.batchesState.kind === 'failed') empty = <Empty text={model.batchesState.message} action="Retry" onAction={() => void model.loadBatches()} />
  else if (model.batchesState.kind !== 'loaded') empty = <Pending label="Loading batches" />
  else if (filtered) empty = <Empty text="No matching coupons" action="Clear filters" onAction={() => { setSearch(''); void model.loadBatches(DEFAULT_BATCH_FILTER) }} />
  else empty = <Empty text="No coupons" />

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Coupons" trailing={{ title: 'Generate coupons', icon: 'hugeicons-add-01', disabled: !year || !types.length, onPress: () => setPresented({ kind: 'generate' }) }} />
      <FlatList
        data={model.batches}
        keyExtractor={(b) => b.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottom + 24 }}
        refreshControl={<RefreshControl {...refresh} />}
        onEndReachedThreshold={0.5}
        onEndReached={() => { if (!model.loadMoreError) void model.loadMore() }}
        ListFooterComponent={model.isLoadingMore ? <ActivityIndicator style={styles.more} accessibilityLabel="Loading more batches" /> : model.loadMoreError ? (
          <Notice icon="cloud-off" title="Couldn't load more batches" detail={model.loadMoreError} action="Retry" onAction={() => void model.loadMore()} />
        ) : undefined}
        renderItem={({ item, index }) => (
          <BatchRow batch={item} first={index === 0} last={index === model.batches.length - 1} timeZone={timeZone}
            onPress={() => onOpenBatch({ id: item.id, typeName: item.type_name, prefix: item.prefix })} />
        )}
      />
      <platform.Sheet visible={!!presented} onDismiss={() => setPresented(null)} dismissDisabled={model.busy}>
        {presented?.kind === 'generate' && <GenerateSheet model={model} platform={platform} onClose={() => setPresented(null)} onGenerated={opened} />}
        {presented?.kind === 'type' && <TypeSheet edit={presented.edit} model={model} platform={platform} onClose={() => setPresented(null)} />}
      </platform.Sheet>
    </View>
  )
}

function BatchRow({ batch, first, last, timeZone, onPress }: { batch: CouponBatch; first: boolean; last: boolean; timeZone: string | null; onPress: () => void }) {
  const theme = useTheme()
  const when = [shortDay(batch.created_at, timeZone), batch.created_by_name].filter(Boolean).join(' · ')
  return (
    <GroupedRow first={first} last={last} onPress={onPress} label={[batchTitle(batch), batchCounts(batch), when, batch.closed ? 'Closed year' : null].filter(Boolean).join(', ')}>
      <View style={rows.text}>
        <Text variant="title" numberOfLines={2}>{batchTitle(batch)}</Text>
        <Text variant="small" color={theme.muted} numberOfLines={2}>{batchCounts(batch)}</Text>
        <Text variant="small" color={theme.muted} numberOfLines={1}>{when}</Text>
      </View>
      {batch.closed && <Badge text="Closed year" tone="muted" />}
    </GroupedRow>
  )
}

const styles = StyleSheet.create({
  header: { paddingTop: 8, paddingBottom: 12, gap: 12 },
  more: { paddingVertical: 16 },
})
