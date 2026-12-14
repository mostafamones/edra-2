/** "13 Dec" in the academy's zone (device zone until it is known). */
export const shortDay = (iso: string, timeZone: string | null) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(timeZone && iso.length > 10 ? { timeZone } : {}) })

/** "13 Dec · 14:00" in the academy's zone. */
export const dayTime = (iso: string, timeZone: string | null) =>
  `${shortDay(iso, timeZone)} · ${new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...(timeZone ? { timeZone } : {}) })}`
