import { useEffect, useRef, useState } from 'react'
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { Bone, BoneLine, InlineBone, Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { copySensitive } from '../../platform/services/clipboard.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useDebounced, useModel } from '../sessions/screens/hooks.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import { shortDay } from '../students/format.ts'
import type { CouponBatchRef } from '../students/navigation.ts'
import type { TeachingDeps } from '../teaching/models.ts'
import { Empty, SearchField, SectionTitle } from '../teaching/ui.tsx'
import type { CouponBatch, CouponColor, CouponType } from './contract.ts'
import { couponEvents, CouponsModel, DEFAULT_BATCH_FILTER, type GeneratedBatch, type Outcome } from './models.ts'
import type { IssueReceipt } from './contract.ts'
import { batchUnused, spokenCode, typeKey } from './present.ts'
import { GenerateSheet, TypeSheet, TypesSheet, type TypeEdit } from './sheets.tsx'
import { GroupedRow, PendingNotice, resolveColor, styles as rows, Ticket, TypeTag, useAfterDialog, type CouponsPlatform } from './ui.tsx'
import { useSheetHandoff } from '../../design/sheetHandoff.ts'

type Presented = { kind: 'generate'; type?: string } | { kind: 'types' } | { kind: 'type'; edit: TypeEdit } | null

const FLASH_MS = 950

/**
 * The academy's Coupons, opened from the Students menu. Each type of the open year is a ticket: tapping its upper half
 * copies the next code of the rotation shared by every staff member (the server skips codes already copied this round
 * and asks before reusing one), and its stub generates a batch of that type. Below, the last code copied here and the
 * academy-wide batches, searched by type or code. Managers manage types from a sheet. Mounted per academy selection.
 */
export function CouponsScreen({ context, deps, timeZone, platform, onOpenBatch }: {
  context: AcademyContext; deps: TeachingDeps; timeZone: string | null; platform: CouponsPlatform
  onOpenBatch: (batch: CouponBatchRef) => void
}) {
  const theme = useTheme()
  const { width } = useWindowDimensions()
  const [model] = useState(() => new CouponsModel(context, deps))
  useModel(model)
  useEffect(() => void model.load(), [model])
  useEffect(() => couponEvents.subscribe(() => void model.load()), [model])
  const [search, setSearch] = useState('')
  // One sheet per detent: Types (medium) and a type's editor (large) hand off instead of resizing one sheet.
  const sheets = useSheetHandoff<NonNullable<Presented>>((sheet) => (sheet.kind === 'type' ? 'large' : 'medium'))
  const presented = sheets.shown
  const setPresented = sheets.present
  const [message, setMessage] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (flashTimer.current) clearTimeout(flashTimer.current) }, [])
  const afterDialog = useAfterDialog()
  useDebounced(search, search ? 300 : 0, () => {
    if (model.typesState.kind !== 'loaded' && !model.types) return
    if (search.trim() !== model.filter.search) void model.loadBatches({ ...model.filter, search: search.trim() })
  })
  const refresh = useRefresh(() => model.load())
  const bottom = platform.useBottomInset()
  const types = model.types?.types ?? []
  const year = model.types?.year ?? null
  const manager = model.manager
  // A command pending in a sheet keeps the sheet's own Retry; the list shows the others (such as an unconfirmed copy).
  const pending = model.pending && !sheets.active ? model.pending : null
  // Two tickets fill the row; with more, the third peeks so the row reads as scrollable.
  const ticketWidth = Math.floor(types.length > 2 ? (width - 32 - 12) * 0.44 : (width - 32 - 12) / 2)
  const colorOf = (typeName: string) => { const i = types.findIndex((t) => t.name === typeName); return resolveColor(types[i]?.color, Math.max(0, i)) }

  const opened = (batch: GeneratedBatch) => {
    setPresented(null)
    setSearch('')
    onOpenBatch({ id: batch.batch_id, typeName: batch.type_name, prefix: batch.prefix, color: colorOf(batch.type_name), quantity: batch.quantity })
  }

  const showFlash = (type: CouponType) => {
    if (flashTimer.current) clearTimeout(flashTimer.current)
    setFlash(typeKey(type))
    flashTimer.current = setTimeout(() => setFlash(null), FLASH_MS)
  }
  const askReuse = (type: CouponType) => platform.present({
    style: 'alert',
    title: 'All codes copied',
    message: 'Someone may still redeem the first code. Reusing it could leave one student without access.',
    actions: [
      { title: 'Cancel', role: 'cancel' },
      { title: 'Generate fresh coupons', onPress: () => afterDialog(() => setPresented({ kind: 'generate', type: typeKey(type) })) },
      { title: 'Copy first code again', role: 'destructive', onPress: () => void copy(type, true) },
    ],
  })
  // An answered copy: the code goes to the clipboard (marked sensitive) and the ticket confirms it; a full round asks.
  const settleIssue = async (type: CouponType | null, outcome: Outcome<IssueReceipt> | null) => {
    if (!outcome) return
    if (!outcome.ok) {
      if (!outcome.uncertain) setMessage(outcome.code === 'COUPON_UNAVAILABLE' ? 'No unused codes left.' : outcome.message)
      return
    }
    const receipt = outcome.value
    if (receipt.reuse_required) return type ? askReuse(type) : undefined
    const copied = await copySensitive(receipt.coupon.display_code)
    if (copied === null) setMessage("Copying isn't available in this build.")
    else if (!copied) setMessage("Couldn't copy the code.")
    else if (type) showFlash(type)
  }
  const copy = async (type: CouponType, reuse = false) => {
    setMessage(null)
    await settleIssue(type, await model.issue(type, reuse))
  }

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
          if (outcome?.ok) setPresented({ kind: 'types' })
          else if (outcome && !outcome.uncertain) setMessage(outcome.message)
        },
      },
    ],
  })
  const retry = async () => {
    setMessage(null)
    const kind = model.pending?.kind
    const issuing = model.issuing
    const outcome = await model.retry()
    if (!outcome) return
    if (kind === 'issue') return settleIssue(issuing, outcome as Outcome<IssueReceipt>)
    if (outcome.ok) {
      if (kind === 'generate') opened(outcome.value as GeneratedBatch)
    } else if (!outcome.uncertain) setMessage(outcome.message)
  }

  let typesBody
  if (model.typesState.kind === 'failed' && !model.types) typesBody = <Empty text={model.typesState.message} action="Retry" onAction={() => void model.load()} />
  else if (!model.types) typesBody = <CouponTicketsSkeleton width={ticketWidth} />
  else if (!year) typesBody = <Notice icon="alert-02" title="No open academic year" />
  else if (!types.length) typesBody = <Empty text="No coupon types" />
  else {
    typesBody = (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={rows.bleed} contentContainerStyle={styles.tickets}>
        {types.map((t, i) => (
          <Ticket key={typeKey(t)} type={t} color={resolveColor(t.color, i)} width={ticketWidth} flashing={flash === typeKey(t)} busy={model.busy || !!model.pending}
            onCopy={() => void copy(t)} onGenerate={model.pending ? undefined : () => setPresented({ kind: 'generate', type: typeKey(t) })} />
        ))}
      </ScrollView>
    )
  }

  const last = model.lastCopied
  const header = (
    <View style={styles.header}>
      {model.typesState.kind === 'failed' && model.types && <Notice icon="wifi-off-01" title="Couldn't refresh coupons" detail={model.typesState.message} action="Retry" onAction={() => void model.load()} />}
      {pending && <PendingNotice pending={pending} busy={model.busy} onRetry={() => void retry()} onDiscard={() => model.discardPending()} />}
      {message && <Notice icon="alert-02" tone="warning" title={message} />}
      <SectionTitle gap={12} title="Coupon types" trailing={manager && year ? (
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setPresented({ kind: 'types' })}>
          <Text variant="callout" color={theme.accentText}>Manage</Text>
        </Pressable>
      ) : undefined} />
      {typesBody}
      {last && (
        <Pressable accessibilityRole="button" accessibilityLabel={`Last copied, ${spokenCode(last.display_code)}`}
          onPress={() => onOpenBatch({ id: last.batch_id, typeName: last.type_name, prefix: last.prefix, color: colorOf(last.type_name), focus: last.id })}
          style={({ pressed }) => [styles.last, pressed && { opacity: 0.6 }]}>
          <FeatureIcon name="tick-02" size={18} color={theme.accentText} />
          <Text variant="caption" color={theme.muted}>Last copied</Text>
          <Text variant="callout" style={styles.lastCode} numberOfLines={1}>{last.display_code}</Text>
          <FeatureIcon name="chevron-right" size={16} color={theme.muted} />
        </Pressable>
      )}
      {model.types && (
        <>
          <SectionTitle gap={12} title="Batches" />
          <SearchField value={search} onChange={setSearch} label="Search type or coupon code" />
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
  else if (model.batchesState.kind !== 'loaded') empty = <CouponBatchesSkeleton />
  else if (model.filter.search || model.filter.prefix) empty = <Empty text="No matching batches" action="Clear search" onAction={() => { setSearch(''); void model.loadBatches(DEFAULT_BATCH_FILTER) }} />
  else empty = <Empty text="No coupons" />

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Coupons" trailing={{ title: 'New Batch', icon: 'hugeicons-add-01', disabled: !year || !types.length, onPress: () => setPresented({ kind: 'generate' }) }} />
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
        ListFooterComponent={model.isLoadingMore ? (
          <View style={styles.more}>
            <InlineBone width={120} height={14} radius={7} label="Loading more batches" />
          </View>
        ) : model.loadMoreError ? (
          <Notice icon="cloud-off" title="Couldn't load more batches" detail={model.loadMoreError} action="Retry" onAction={() => void model.loadMore()} />
        ) : undefined}
        renderItem={({ item, index }) => (
          <BatchRow batch={item} color={colorOf(item.type_name)} first={index === 0} last={index === model.batches.length - 1} timeZone={timeZone}
            onPress={() => onOpenBatch({ id: item.id, typeName: item.type_name, prefix: item.prefix, color: colorOf(item.type_name), quantity: item.quantity, createdAt: item.created_at, createdBy: item.created_by_name })} />
        )}
      />
      {(['medium', 'large'] as const).map((detent) => (
      <platform.Sheet key={detent} visible={sheets.visible(detent)} detent={detent} onDismiss={sheets.dismissed} dismissDisabled={model.busy}>
        {sheets.visible(detent) && presented?.kind === 'generate' && <GenerateSheet model={model} platform={platform} initialType={presented.type} onClose={() => setPresented(null)} onGenerated={opened} />}
        {sheets.visible(detent) && presented?.kind === 'types' && (
          <TypesSheet model={model} platform={platform}
            onEdit={(type) => setPresented({ kind: 'type', edit: { mode: 'edit', type, color: resolveColor(type.color, types.indexOf(type)) } })}
            onCreate={() => setPresented({ kind: 'type', edit: { mode: 'create', color: resolveColor(null, types.length) } })} onClose={() => setPresented(null)} />
        )}
        {sheets.visible(detent) && presented?.kind === 'type' && <TypeSheet edit={presented.edit} model={model} platform={platform} onDelete={remove} onClose={() => setPresented({ kind: 'types' })} />}
      </platform.Sheet>
      ))}
    </View>
  )
}

function BatchRow({ batch, color, first, last, timeZone, onPress }: {
  batch: CouponBatch; color: CouponColor; first: boolean; last: boolean; timeZone: string | null; onPress: () => void
}) {
  const theme = useTheme()
  const when = [shortDay(batch.created_at, timeZone), batch.created_by_name].filter(Boolean).join(' · ')
  const unused = batchUnused(batch)
  const title = `${batch.type_name} · ${batch.quantity}`
  return (
    <GroupedRow first={first} last={last} onPress={onPress} label={[title, when, `${unused} unused`, batch.closed ? 'Closed year' : null].filter(Boolean).join(', ')}>
      <TypeTag color={color} />
      <View style={rows.text}>
        <Text variant="title" numberOfLines={1}>{title}</Text>
        <Text variant="small" color={theme.muted} numberOfLines={1}>{batch.closed ? `${when} · Closed year` : when}</Text>
      </View>
      <Text variant="caption" color={theme.muted}>{unused} unused</Text>
      <FeatureIcon name="chevron-right" size={15} color={theme.muted} />
    </GroupedRow>
  )
}

/** Matches two horizontal coupon ticket cards. */
function CouponTicketsSkeleton({ width }: { width: number }) {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading coupon types" style={styles.skeletonTickets}>
      {[0, 1].map((i) => (
        <View key={i} style={[styles.skeletonTicket, { width, backgroundColor: theme.card, borderColor: theme.border }]}>
          <BoneLine height={20} size={13} width="64%" />
          <BoneLine height={28} size={20} width="42%" />
          <View style={[styles.skeletonTicketStub, { borderTopColor: theme.border }]}>
            <BoneLine height={16} size={10} width="54%" />
          </View>
        </View>
      ))}
    </View>
  )
}

/** Matches grouped coupon batch rows: color tag, title + meta, unused count, and chevron. */
function CouponBatchesSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading batches" style={[styles.skeletonBatches, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {(['60%', '48%', '68%', '54%'] as const).map((titleWidth, i) => (
        <View key={i}>
          {i > 0 && <View style={[styles.skeletonRule, { backgroundColor: theme.border }]} />}
          <View style={styles.skeletonBatchRow}>
            <Bone style={styles.skeletonTag} />
            <View style={rows.text}>
              <BoneLine height={20} size={13} width={titleWidth} />
              <BoneLine height={18} size={11} width="44%" />
            </View>
            <Bone style={styles.skeletonCount} />
          </View>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  header: { paddingTop: 8, paddingBottom: 12, gap: 12 },
  tickets: { flexDirection: 'row', gap: 12, paddingHorizontal: 16 },
  last: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 4 },
  lastCode: { flex: 1, textAlign: 'right', fontVariant: ['tabular-nums'], letterSpacing: 0.5 },
  more: { paddingVertical: 16, alignItems: 'center' },
  skeletonTickets: { flexDirection: 'row', gap: 12 },
  skeletonTicket: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth * 2, padding: 14, gap: 8 },
  skeletonTicketStub: { borderTopWidth: StyleSheet.hairlineWidth * 2, paddingTop: 10, marginTop: 4 },
  skeletonBatches: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  skeletonBatchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 13, minHeight: 62 },
  skeletonTag: { width: 12, height: 28, borderRadius: 6 },
  skeletonCount: { width: 52, height: 12, borderRadius: 6 },
  skeletonRule: { height: StyleSheet.hairlineWidth, marginHorizontal: 14 },
})
