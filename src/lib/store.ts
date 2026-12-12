import { del, get, set } from 'idb-keyval'
import type { Txn } from './types'

const TXNS = 'txns.v1'
const OVR = 'overrides.v1'

export async function loadTxns(): Promise<Txn[]> {
  return (await get<Txn[]>(TXNS)) ?? []
}
export async function saveTxns(t: Txn[]) {
  await set(TXNS, t)
  // Ask the browser not to evict our data; iOS may ignore this.
  try {
    await navigator.storage?.persist?.()
  } catch {
    /* ignore */
  }
}
export async function loadOverrides(): Promise<Record<string, string>> {
  return (await get<Record<string, string>>(OVR)) ?? {}
}
export async function saveOverrides(o: Record<string, string>) {
  await set(OVR, o)
}
export async function wipe() {
  await del(TXNS)
  await del(OVR)
}

export function mergeTxns(a: Txn[], b: Txn[]): Txn[] {
  const m = new Map<string, Txn>()
  for (const t of [...a, ...b]) m.set(t.id, t)
  return [...m.values()].sort((x, y) => y.time - x.time)
}
