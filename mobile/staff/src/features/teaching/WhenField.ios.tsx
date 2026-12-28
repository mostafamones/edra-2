import { DatePicker, Host } from '@expo/ui/swift-ui'
import { accessibilityLabel, datePickerStyle, environment, labelsHidden } from '@expo/ui/swift-ui/modifiers'
import { useEffect, useState, type ReactNode } from 'react'
import { timeFormat } from '../../core/clock.ts'

const pad = (n: number) => String(n).padStart(2, '0')
const STEP = 15

const toDate = (mode: 'date' | 'time', value: string) => mode === 'date'
  ? new Date(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10)), 12)
  : new Date(2000, 0, 1, Number(value.slice(0, 2)), Number(value.slice(3, 5)))

/** The nearest quarter hour, within the same day (23:53 → 23:45). */
const snap = (d: Date) => {
  const minutes = Math.min(23 * 60 + 45, Math.round((d.getHours() * 60 + d.getMinutes()) / STEP) * STEP)
  return new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60)
}

/**
 * The system's compact date or time picker (as in Calendar's new event). Values are academy wall-clock strings
 * (`YYYY-MM-DD`, `HH:MM`), read and written through local date parts, so the device's own time zone never shifts them.
 * Times snap to 15 minutes: SwiftUI's picker has no interval, so a chosen time settles on the nearest quarter.
 */
export function WhenField({ mode, value, onChange, label, minimum, wheel }: {
  mode: 'date' | 'time'; value: string; onChange: (value: string) => void; label: string
  /** Earliest selectable date (`YYYY-MM-DD`). */
  minimum?: string
  /** The menu used where the system picker isn't available (Android). */
  fallback: ReactNode
  /** An inline wheel instead of the compact capsule, for places a popover has no room (a short sheet's last row). */
  wheel?: boolean
}) {
  const [selection, setSelection] = useState(() => toDate(mode, value))
  useEffect(() => setSelection(toDate(mode, value)), [mode, value])
  const start = minimum ? new Date(Number(minimum.slice(0, 4)), Number(minimum.slice(5, 7)) - 1, Number(minimum.slice(8, 10))) : undefined
  const change = (d: Date) => {
    if (mode === 'date') return onChange(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`)
    const snapped = snap(d)
    // Show the raw pick, then the quarter, so the wheel moves even when the quarter equals the current value.
    setSelection(d)
    requestAnimationFrame(() => setSelection(snapped))
    onChange(`${pad(snapped.getHours())}:${pad(snapped.getMinutes())}`)
  }
  return (
    <Host matchContents>
      <DatePicker selection={selection} displayedComponents={[mode === 'date' ? 'date' : 'hourAndMinute']} range={start ? { start } : undefined}
        // 24-hour times and day-month dates, as everywhere else in Edra, whatever the device's region.
        modifiers={[labelsHidden(), datePickerStyle(wheel ? 'wheel' : 'compact'), environment('locale', mode === 'time' && timeFormat() === '12h' ? 'en_US' : 'en_GB'), accessibilityLabel(label)]}
        onDateChange={change} />
    </Host>
  )
}
