import { useEffect, useState } from 'react'
import { FlatList, RefreshControl, Share, StyleSheet, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { clipboardAvailable, copySensitive } from '../../platform/services/clipboard.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import { dayTime } from '../students/format.ts'
import { Badge, Field, Group, type Tone } from '../students/ui.tsx'
import type { TeachingDeps } from '../teaching/models.ts'
import { Empty, Pending } from '../teaching/ui.tsx'
import type { CouponBatchRef } from '../students/navigation.ts'
import type { Coupon, CouponStatus } from './contract.ts'
import { couponEvents, CouponBatchModel, shareCodes } from './models.ts'
import {
  batchTitle, CODE_FILTERS, couponCount, filterCodes, redemptionLine, shareHeading, spokenCode, statusCounts, STATUS_LABEL, unusedIds, type CodeFilter,
} from './present.ts'
import { FilterPills, GroupedRow, PendingNotice, styles as rows, useAfterDialog, type CouponsPlatform } from './ui.tsx'

const TONE: Record<CouponStatus, Tone> = { unused: 'good', redeemed: 'muted', revoked: 'bad' }

/**
 * One batch's coupons with their original prefix and status. Unused codes can be copied (marked sensitive) or handed
 * to the system share sheet, one or all of them; managers revoke unused codes after confirming. Printing stays a
 * browser-only web action. Codes live only while this screen is open and are never logged or stored.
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
  const [message, setMessage] = useState<{ text: string; done: boolean } | null>(null)
  const refresh = useRefresh(() => model.load())
  const bottom = platform.useBottomInset()
  const counts = statusCounts(model.codes)
  const codes = filterCodes(model.codes, filter)
  const title = batchTitle({ type_name: batch.typeName, prefix: batch.prefix })
  const canCopy = clipboardAvailable()
  const afterDialog = useAfterDialog()

  // The share sheet opens only after the dialog that asked for it has gone, and only for codes that are still unused
  // in this batch for the current academy; dismissing it is not an error.
  const share = async (ids: readonly string[]) => {
    const result = await shareCodes(model, ids, shareHeading(academyName, batch.typeName), Share.share)
    if (result === 'failed') setMessage({ text: "Couldn't open sharing.", done: false })
    else if (result === 'stale') setMessage({ text: 'These coupons changed. Review them and share again.', done: false })
  }
  const shareAll = () => {
    const ids = unusedIds(model.codes)
    if (!ids.length) return
    platform.present({
      style: 'alert',
      title: `Share ${ids.length} unused ${ids.length === 1 ? 'code' : 'codes'}?`,
      actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Share', onPress: () => afterDialog(() => void share(ids)) }],
    })
  }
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
      { title: 'Revoke coupon', role: 'destructive', onPress: async () => { setMessage(null); settle(await model.revoke(coupon)) } },
    ],
  })
  const act = (coupon: Coupon) => platform.present({
    style: 'actionSheet',
    title: coupon.display_code,
    actions: [
      ...(canCopy ? [{ title: 'Copy code', onPress: () => void copySensitive(coupon.display_code).then((ok) => ok && setMessage({ text: 'Code copied', done: true })) }] : []),
      { title: 'Share code', onPress: () => afterDialog(() => void share([coupon.id])) },
      ...(model.manager && !model.pending ? [{ title: 'Revoke coupon', role: 'destructive' as const, onPress: () => afterDialog(() => revoke(coupon)) }] : []),
      { title: 'Cancel', role: 'cancel' as const },
    ],
  })

  let empty
  if (model.state.kind === 'failed' && !model.codes.length) empty = <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
  else if (model.state.kind !== 'loaded' && !model.codes.length) empty = <Pending label="Loading coupons" />
  else if (model.codes.length) empty = <Empty text="No matching coupons" action="Clear filters" onAction={() => setFilter('all')} />
  else empty = <Empty text="No coupons" />

  const header = model.codes.length > 0 || model.pending || message ? (
    <View style={styles.header}>
      {model.state.kind === 'failed' && <Notice icon="wifi-off-01" title="Couldn't refresh coupons" detail={model.state.message} action="Retry" onAction={() => void model.load()} />}
      {model.pending && <PendingNotice pending={model.pending} busy={model.busy} onRetry={async () => settle(await model.retry())} onDiscard={() => model.discardPending()} />}
      {message && <Notice icon={message.done ? 'tick-02' : 'alert-02'} tone={message.done ? 'success' : 'warning'} title={message.text} />}
      {model.codes.length > 0 && (
        <>
          <Group>
            <Field label="Coupons" value={String(model.codes.length)} />
            <Field label="Unused" value={String(counts.unused)} />
            <Field label="Redeemed" value={String(counts.redeemed)} />
            <Field label="Revoked" value={String(counts.revoked)} />
          </Group>
          <FilterPills items={CODE_FILTERS} value={filter} onChange={setFilter} />
        </>
      )}
    </View>
  ) : undefined

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={title}
        trailing={{ title: counts.unused ? `Share ${couponCount(counts.unused)}` : 'Share', icon: 'hugeicons-share-08', disabled: !counts.unused, onPress: shareAll }} />
      <FlatList
        data={codes}
        keyExtractor={(c) => c.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={{ padding: 16, paddingBottom: bottom + 24 }}
        refreshControl={<RefreshControl {...refresh} />}
        renderItem={({ item, index }) => {
          const line = item.status === 'redeemed'
            ? [redemptionLine(item), item.redeemed_at ? dayTime(item.redeemed_at, timeZone) : null].filter(Boolean).join(' · ')
            : null
          return (
            <GroupedRow first={index === 0} last={index === codes.length - 1} onPress={item.status === 'unused' ? () => act(item) : undefined} disabled={model.busy}
              label={[spokenCode(item.display_code), STATUS_LABEL[item.status], line].filter(Boolean).join(', ')}>
              <View style={rows.text}>
                <Text variant="title" style={styles.code} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{item.display_code}</Text>
                {!!line && <Text variant="small" color={theme.muted} numberOfLines={2}>{line}</Text>}
              </View>
              <Badge text={STATUS_LABEL[item.status]} tone={TONE[item.status]} />
            </GroupedRow>
          )
        }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  header: { gap: 12, marginBottom: 12 },
  code: { fontVariant: ['tabular-nums'], letterSpacing: 0.5 },
})
