import { useEffect, useRef, useState } from 'react'
import { FlatList, Pressable, RefreshControl, ScrollView, Share, StyleSheet, View } from 'react-native'
import { Bone, BoneLine, Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import { clipboardAvailable, copySensitive } from '../../platform/services/clipboard.ts'
import { csvShareAvailable, shareCsv } from '../../platform/services/csv.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import { dayTime, shortDay } from '../students/format.ts'
import { Field, Group } from '../students/ui.tsx'
import type { TeachingDeps } from '../teaching/models.ts'
import { Empty, SearchField } from '../teaching/ui.tsx'
import type { CouponBatchRef } from '../students/navigation.ts'
import type { Coupon, CouponStatus } from './contract.ts'
import { couponEvents, CouponBatchModel, shareCodes } from './models.ts'
import {
  batchTitle, CODE_FILTERS, copiedCount, couponsCsv, csvName, redemptionLine, searchCodes, shareHeading, spokenCode, STATUS_LABEL, unusedIds, type CodeFilter,
} from './present.ts'
import { FilterPills, GroupedRow, PendingNotice, styles as rows, TypeTag, useAfterDialog, type CouponsPlatform } from './ui.tsx'

/**
 * One batch's coupons with their original prefix, status and whether staff already copied them for a student. Unused
 * codes are copied (marked sensitive) or shared one at a time from the coupon sheet, or together with Copy and Share;
 * every copy is recorded so the shared rotation skips it, and copying an already copied code asks first. CSV hands the
 * matching codes to the share sheet. Managers revoke unused codes after confirming. Printing stays on the web. Codes
 * live only while this screen is open and are never logged or stored.
 */
export function CouponBatchScreen({ context, deps, batch, academyName, timeZone, platform }: {
  context: AcademyContext; deps: TeachingDeps; batch: CouponBatchRef; academyName: string; timeZone: string | null; platform: CouponsPlatform
}) {
  const theme = useTheme()
  const [model] = useState(() => new CouponBatchModel(context, batch.id, deps))
  useModel(model)
  useEffect(() => {
    void model.load()
    return () => model.dispose()
  }, [model])
  const [filter, setFilter] = useState<CodeFilter>('all')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [message, setMessage] = useState<{ text: string; done: boolean } | null>(null)
  const refresh = useRefresh(() => model.load())
  const bottom = platform.useBottomInset()
  const codes = searchCodes(model.codes, filter, query)
  const matchingUnused = unusedIds(codes)
  const title = batchTitle({ type_name: batch.typeName, prefix: batch.prefix })
  const canCopy = clipboardAvailable()
  const canCsv = csvShareAvailable()
  const afterDialog = useAfterDialog()
  const selected = model.codes.find((c) => c.id === open) ?? null

  // The last copied code opens in its coupon sheet once the batch has loaded.
  const focused = useRef(false)
  useEffect(() => {
    if (focused.current || !batch.focus || model.state.kind !== 'loaded') return
    focused.current = true
    if (model.codes.some((c) => c.id === batch.focus)) setOpen(batch.focus)
  }, [batch.focus, model.state.kind, model.codes])

  // A recorded copy refreshes the Coupons list's counts; an unconfirmed one keeps its own Retry.
  const recorded = async (ids: readonly string[]) => {
    const outcome = await model.markCopied(ids)
    if (outcome?.ok) couponEvents.emit()
    else if (outcome && !outcome.uncertain) setMessage({ text: outcome.message, done: false })
  }
  // The share sheet opens only after the dialog that asked for it has gone, and only for codes that are still unused.
  const share = async (ids: readonly string[]) => {
    const result = await shareCodes(model, ids, shareHeading(academyName, batch.typeName), Share.share)
    if (result === 'failed') setMessage({ text: "Couldn't open sharing.", done: false })
    else if (result === 'stale') setMessage({ text: 'These coupons changed. Review them and share again.', done: false })
    else if (result === 'shared') void recorded(ids)
  }
  const copyCodes = async (ids: readonly string[]) => {
    const text = model.shareable(ids)
    if (!text) return setMessage({ text: 'These coupons changed. Review them and copy again.', done: false })
    const ok = await copySensitive(text.join('\n'))
    if (!ok) return setMessage({ text: "Couldn't copy the codes.", done: false })
    setMessage({ text: text.length === 1 ? 'Code copied' : `${text.length} codes copied`, done: true })
    void recorded(ids)
  }
  // Codes already with a student are reused only after confirming.
  const confirmBulk = (verb: 'Copy' | 'Share', run: (ids: readonly string[]) => void) => {
    const ids = matchingUnused
    if (!ids.length) return
    const already = copiedCount(codes)
    platform.present({
      style: 'alert',
      title: `${verb} ${ids.length} ${ids.length === 1 ? 'code' : 'codes'}?`,
      message: already ? `${already} ${already === 1 ? 'was' : 'were'} already copied.` : undefined,
      actions: [{ title: 'Cancel', role: 'cancel' }, { title: verb, onPress: () => afterDialog(() => run(ids)) }],
    })
  }
  const exportCsv = async () => {
    if (!codes.length) return
    const ok = await shareCsv(csvName(batch.prefix, batch.createdAt), couponsCsv(codes))
    if (!ok) setMessage({ text: "Couldn't open sharing.", done: false })
  }
  const one = (coupon: Coupon, run: () => void) => {
    if (coupon.status !== 'unused' || !coupon.copied_at) return run()
    platform.present({
      style: 'alert',
      title: 'Already copied',
      message: 'This code may already be with a student.',
      actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Use this code again', role: 'destructive', onPress: () => afterDialog(run) }],
    })
  }
  const copyOne = (coupon: Coupon) => one(coupon, () => {
    if (coupon.status === 'unused') return void copyCodes([coupon.id])
    void copySensitive(coupon.display_code).then((ok) => ok && setMessage({ text: 'Code copied', done: true }))
  })
  const shareOne = (coupon: Coupon) => one(coupon, () => { setOpen(null); afterDialog(() => void share([coupon.id])) })
  const settle = (outcome: Awaited<ReturnType<CouponBatchModel['revoke']>>) => {
    if (!outcome) return
    if (outcome.ok) {
      couponEvents.emit()
      return setMessage({ text: 'Coupon revoked', done: true })
    }
    setMessage(outcome.uncertain ? null : { text: outcome.message, done: false })
  }
  const revoke = (coupon: Coupon) => model.codes.some((c) => c.id === coupon.id && c.status === 'unused') && !model.pending && platform.present({
    style: 'alert',
    title: `Revoke ${coupon.display_code}?`,
    message: 'It can no longer be redeemed.',
    actions: [
      { title: 'Cancel', role: 'cancel' },
      { title: 'Revoke coupon', role: 'destructive', onPress: async () => { setOpen(null); setMessage(null); settle(await model.revoke(coupon)) } },
    ],
  })

  let empty
  if (model.state.kind === 'failed' && !model.codes.length) empty = <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
  else if (model.state.kind !== 'loaded' && !model.codes.length) empty = <CouponCodesSkeleton />
  else if (model.codes.length) empty = <Empty text="No matching coupons" action="Clear filters" onAction={() => { setFilter('all'); setQuery('') }} />
  else empty = <Empty text="No coupons" />

  const meta = [batch.createdAt ? shortDay(batch.createdAt, timeZone) : null, batch.createdBy].filter(Boolean).join(' · ')
  const header = (
    <View style={styles.header}>
      {model.state.kind === 'failed' && model.codes.length > 0 && <Notice icon="wifi-off-01" title="Couldn't refresh coupons" detail={model.state.message} action="Retry" onAction={() => void model.load()} />}
      {model.pending && <PendingNotice pending={model.pending} busy={model.busy} onRetry={async () => settle(await model.retry())} onDiscard={() => model.discardPending()} />}
      {message && <Notice icon={message.done ? 'tick-02' : 'alert-02'} tone={message.done ? 'success' : 'warning'} title={message.text} />}
      <View style={styles.top}>
        <TypeTag color={batch.color ?? 'green'} size={44} />
        <View style={rows.text}>
          <Text variant="section" numberOfLines={2}>{`${batch.typeName} · ${batch.quantity ?? model.codes.length}`}</Text>
          {!!meta && <Text variant="small" color={theme.muted} numberOfLines={1}>{meta}</Text>}
        </View>
      </View>
      {model.codes.length > 0 && (
        <>
          <View style={styles.actions}>
            {canCopy && <Action icon="copy-01" title="Copy" disabled={!matchingUnused.length || model.busy} onPress={() => confirmBulk('Copy', (ids) => void copyCodes(ids))} />}
            {canCsv && <Action icon="file-export" title="CSV" disabled={!codes.length} onPress={() => void exportCsv()} />}
          </View>
          <SearchField value={query} onChange={setQuery} label="Search code or student" />
          <FilterPills items={CODE_FILTERS} value={filter} onChange={setFilter} />
        </>
      )}
    </View>
  )

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={title}
        trailing={{ title: 'Share codes', icon: 'hugeicons-share-08', disabled: !matchingUnused.length || model.busy, onPress: () => confirmBulk('Share', (ids) => void share(ids)) }} />
      <View style={styles.fill}>
      <FlatList
        data={codes}
        keyExtractor={(c) => c.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, paddingBottom: bottom + 24 }}
        refreshControl={<RefreshControl {...refresh} />}
        renderItem={({ item, index }) => <CodeRow coupon={item} first={index === 0} last={index === codes.length - 1} onPress={() => setOpen(item.id)} />}
      />
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
      <platform.Sheet visible={!!selected} onDismiss={() => setOpen(null)}>
        {selected && (
          <CouponSheet coupon={selected} typeName={batch.typeName} timeZone={timeZone} platform={platform} manager={model.manager && !model.pending}
            busy={model.busy} canCopy={canCopy} onCopy={() => copyOne(selected)} onShare={() => shareOne(selected)} onRevoke={() => revoke(selected)} onClose={() => setOpen(null)} />
        )}
      </platform.Sheet>
    </View>
  )
}

function useStatusColor() {
  const theme = useTheme()
  return (status: CouponStatus) => status === 'redeemed' ? theme.accentText : status === 'revoked' ? theme.danger : theme.muted
}

function CodeRow({ coupon, first, last, onPress }: { coupon: Coupon; first: boolean; last: boolean; onPress: () => void }) {
  const theme = useTheme()
  const color = useStatusColor()
  const line = coupon.status === 'redeemed' ? coupon.student_name : coupon.status === 'unused' && coupon.copied_at ? 'Copied' : null
  return (
    <GroupedRow first={first} last={last} onPress={onPress} label={[spokenCode(coupon.display_code), STATUS_LABEL[coupon.status], line].filter(Boolean).join(', ')}>
      <View style={rows.text}>
        <Text variant="callout" style={styles.code} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{coupon.display_code}</Text>
        {!!line && <Text variant="caption" color={coupon.status === 'redeemed' ? theme.muted : theme.accentText} numberOfLines={1}>{line}</Text>}
      </View>
      <Text variant="caption" color={color(coupon.status)}>{STATUS_LABEL[coupon.status]}</Text>
      <FeatureIcon name="chevron-right" size={15} color={theme.muted} />
    </GroupedRow>
  )
}

function Action({ icon, title, disabled, onPress }: { icon: string; title: string; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.action, { backgroundColor: theme.card, borderColor: theme.border, opacity: disabled ? 0.42 : pressed ? 0.7 : 1 }]}>
      <FeatureIcon name={icon} size={17} color={theme.accentText} />
      <Text variant="callout">{title}</Text>
    </Pressable>
  )
}

/** One coupon: its code, status, distribution and redemption, with Copy, Share and (managers, unused) Revoke. */
function CouponSheet({ coupon, typeName, timeZone, platform, manager, busy, canCopy, onCopy, onShare, onRevoke, onClose }: {
  coupon: Coupon; typeName: string; timeZone: string | null; platform: CouponsPlatform; manager: boolean; busy: boolean; canCopy: boolean
  onCopy: () => void; onShare: () => void; onRevoke: () => void; onClose: () => void
}) {
  const theme = useTheme()
  const unused = coupon.status === 'unused'
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Coupon" leading={{ title: 'Done', role: 'cancel', onPress: onClose }} />
      <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.sheet}>
        <Text variant="pageTitle" style={styles.big} accessibilityLabel={spokenCode(coupon.display_code)} selectable adjustsFontSizeToFit numberOfLines={1}>{coupon.display_code}</Text>
        <Group>
          <Field label="Type" value={typeName} />
          <Field label="Status" value={STATUS_LABEL[coupon.status]} />
          {unused && coupon.copied_at ? <Field label="Distribution" value={`Copied ${dayTime(coupon.copied_at, timeZone)}`} /> : null}
          {coupon.status === 'redeemed' && coupon.student_name ? <Field label="Student" value={coupon.student_name} /> : null}
          {coupon.status === 'redeemed' && coupon.lesson_title ? <Field label="Lesson" value={coupon.lesson_title} /> : null}
          {coupon.status === 'redeemed' && coupon.redeemed_at ? <Field label="Redeemed" value={dayTime(coupon.redeemed_at, timeZone)} /> : null}
        </Group>
        {coupon.status === 'redeemed' && !coupon.student_name && !!redemptionLine(coupon) && <Text variant="small" color={theme.muted}>{redemptionLine(coupon)}</Text>}
        <View style={styles.actions}>
          {canCopy && <Action icon="copy-01" title="Copy" disabled={busy} onPress={onCopy} />}
          {unused && <Action icon="share-08" title="Share" disabled={busy} onPress={onShare} />}
        </View>
        {manager && unused && (
          <Pressable accessibilityRole="button" disabled={busy} onPress={onRevoke} style={({ pressed }) => [styles.revoke, pressed && { opacity: 0.6 }]}>
            <Text variant="button" color={theme.danger}>Revoke coupon</Text>
          </Pressable>
        )}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

/** Matches CouponBatchScreen grouped code rows: code + optional student line on left, status label on right. */
function CouponCodesSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading coupons" style={[styles.skeletonCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {([0, 1, 2, 3, 4, 5] as const).map((i) => (
        <View key={i}>
          {i > 0 && <View style={[styles.skeletonHairline, { backgroundColor: theme.border }]} />}
          <View style={styles.skeletonRow}>
            <View style={rows.text}>
              <BoneLine height={20} size={14} width={i % 2 === 0 ? 148 : 132} />
              {i % 3 === 0 && <BoneLine height={14} size={10} width={96} />}
            </View>
            <BoneLine height={14} size={10} width={52} />
          </View>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  header: { gap: 12, marginBottom: 12 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, minHeight: 44, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth * 2, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  code: { fontVariant: ['tabular-nums'], letterSpacing: 0.5 },
  sheet: { padding: 16, gap: 14, paddingBottom: 40 },
  big: { textAlign: 'center', fontVariant: ['tabular-nums'], letterSpacing: 1, paddingVertical: 14 },
  revoke: { minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  fill: { flex: 1 },
  skeletonCard: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  skeletonHairline: { height: StyleSheet.hairlineWidth },
  skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 54 },
})
