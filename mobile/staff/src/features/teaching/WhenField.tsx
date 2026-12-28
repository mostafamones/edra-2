import type { ReactNode } from 'react'

/** Android: the menu passed in (the system date/time picker is iOS only here). */
export function WhenField({ fallback }: {
  mode: 'date' | 'time'; value: string; onChange: (value: string) => void; label: string; minimum?: string; fallback: ReactNode; wheel?: boolean
}) {
  return <>{fallback}</>
}
