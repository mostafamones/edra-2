// Choose once per identity across the inbox, bubbles, quotes and activity portraits.
const accents = [
  ['#93C5FD', '#1D4ED8'], ['#FDBA74', '#B13C09'], ['#C4B5FD', '#6D28D9'],
  ['#67E8F9', '#0E6475'], ['#F9A8D4', '#A21D62'], ['#86EFAC', '#166534'],
  ['#FDE68A', '#775100'], ['#FDA4AF', '#BE123C'],
] as const

export function personColor(id: string, dark: boolean) {
  let hash = 0
  for (const char of id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0
  return accents[hash % accents.length]![dark ? 0 : 1]
}
