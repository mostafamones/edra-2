import { createContext, useContext } from 'react'

// Choose once per identity across the inbox, bubbles, quotes and activity portraits.
const accents = [
  ['#93C5FD', '#1D4ED8'], ['#FDBA74', '#B13C09'], ['#C4B5FD', '#6D28D9'],
  ['#67E8F9', '#0E6475'], ['#F9A8D4', '#A21D62'], ['#86EFAC', '#166534'],
  ['#FDE68A', '#775100'], ['#FDA4AF', '#BE123C'],
] as const

const hashIndex = (id: string) => {
  let hash = 0
  for (const char of id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0
  return hash % accents.length
}

/**
 * Colours for one conversation's people: each keeps its own colour when free, otherwise takes the next free one, so
 * no two people share a colour while there are colours left (eight). Ordered by id, so every device agrees.
 */
export function assignColors(ids: readonly string[]): ReadonlyMap<string, number> {
  const assigned = new Map<string, number>()
  const used = new Set<number>()
  for (const id of [...new Set(ids)].sort()) {
    let index = hashIndex(id)
    if (used.size < accents.length) while (used.has(index)) index = (index + 1) % accents.length
    used.add(index)
    assigned.set(id, index)
  }
  return assigned
}

/** The open conversation's colour assignment; outside one (lists), each person falls back to their own colour. */
export const PersonColors = createContext<ReadonlyMap<string, number> | null>(null)

export function personColor(id: string, dark: boolean, assigned?: ReadonlyMap<string, number> | null) {
  return accents[assigned?.get(id) ?? hashIndex(id)]![dark ? 0 : 1]
}

/** `personColor` within the surrounding conversation's assignment. */
export function usePersonColor() {
  const assigned = useContext(PersonColors)
  return (id: string, dark: boolean) => personColor(id, dark, assigned)
}
