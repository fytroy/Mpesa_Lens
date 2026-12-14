import { FEE_TYPES, KINDS, type Txn } from './types'

/**
 * Backup file format (JSON).
 *  plain:     { app, version, exportedAt, txns, overrides }
 *  encrypted: { app, version, encrypted: true, kdf, iterations, salt, iv, data }
 *             where data = AES-GCM(JSON of the plain payload), key = PBKDF2-SHA256(passphrase).
 * A backup file is untrusted input on restore, so every field is validated and rebuilt.
 */
const APP = 'mpesa-lens'
const VERSION = 1
const ITERATIONS = 250_000
const MAX_BYTES = 60 * 1024 * 1024
const MAX_TXNS = 300_000
const MAX_OVERRIDES = 5_000
const DAY_MS = 86_400_000

export interface BackupData {
  txns: Txn[]
  overrides: Record<string, string>
}

export interface RestoredBackup extends BackupData {
  /** When the backup file was made (epoch ms), if it says so. */
  exportedAt: number | null
}

export class BackupPasswordNeeded extends Error {
  wrong: boolean
  constructor(wrong: boolean) {
    super(wrong ? 'Wrong passphrase' : 'Passphrase required')
    this.wrong = wrong
  }
}

const b64 = (buf: ArrayBuffer | Uint8Array) => {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function deriveKey(pass: string, salt: Uint8Array, iterations: number) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function createBackup(data: BackupData, passphrase?: string): Promise<string> {
  const payload = JSON.stringify({ txns: data.txns, overrides: data.overrides })
  const head = { app: APP, version: VERSION, exportedAt: new Date().toISOString() }
  if (!passphrase) return JSON.stringify({ ...head, ...JSON.parse(payload) })
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(passphrase, salt, ITERATIONS)
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(payload))
  return JSON.stringify({
    ...head,
    encrypted: true,
    kdf: 'PBKDF2-SHA256',
    iterations: ITERATIONS,
    salt: b64(salt),
    iv: b64(iv),
    data: b64(ct),
  })
}

export function isEncryptedBackup(text: string): boolean {
  try {
    const j = JSON.parse(text)
    return j?.app === APP && j?.encrypted === true
  } catch {
    return false
  }
}

const str = (v: unknown, max = 500): v is string => typeof v === 'string' && v.length <= max
const num = (v: unknown): v is number => typeof v === 'number' && isFinite(v) && v >= 0 && v < 1e12

function cleanTxn(x: unknown): Txn | null {
  if (!x || typeof x !== 'object') return null
  const t = x as Record<string, unknown>
  if (!str(t.id, 1000) || !str(t.receipt, 40) || !str(t.details, 500) || !str(t.status, 40) || !str(t.party, 200)) return null
  if (typeof t.time !== 'number' || !isFinite(t.time) || t.time < 0 || t.time > 4e12) return null
  if (!num(t.amountIn) || !num(t.amountOut)) return null
  if (t.balance !== null && !(typeof t.balance === 'number' && isFinite(t.balance) && Math.abs(t.balance) < 1e12)) return null
  if (!KINDS.includes(t.kind as Txn['kind'])) return null
  if (t.feeType !== undefined && !FEE_TYPES.includes(t.feeType as never)) return null
  return {
    id: t.id,
    receipt: t.receipt,
    time: t.time,
    details: t.details,
    status: t.status,
    amountIn: t.amountIn,
    amountOut: t.amountOut,
    balance: t.balance as number | null,
    kind: t.kind as Txn['kind'],
    feeType: t.feeType as Txn['feeType'],
    party: t.party,
  }
}

function cleanPayload(p: unknown): BackupData {
  if (!p || typeof p !== 'object') throw new Error('This file is not a valid backup.')
  const o = p as { txns?: unknown; overrides?: unknown }
  if (!Array.isArray(o.txns)) throw new Error('This file is not a valid backup.')
  if (o.txns.length > MAX_TXNS) throw new Error('Backup has too many transactions.')
  const txns: Txn[] = []
  for (const x of o.txns) {
    const c = cleanTxn(x)
    if (!c) throw new Error('Backup contains a damaged transaction, so it was not restored.')
    txns.push(c)
  }
  const overrides: Record<string, string> = {}
  if (o.overrides && typeof o.overrides === 'object') {
    for (const [k, v] of Object.entries(o.overrides).slice(0, MAX_OVERRIDES)) {
      if (str(k, 200) && str(v, 60)) overrides[k] = v
    }
  }
  return { txns, overrides }
}

export async function readBackup(text: string, passphrase?: string): Promise<RestoredBackup> {
  if (text.length > MAX_BYTES) throw new Error('That file is too large to be a backup.')
  let j: Record<string, unknown>
  try {
    j = JSON.parse(text)
  } catch {
    throw new Error('This file is not a valid backup.')
  }
  if (!j || j.app !== APP) throw new Error('This is not an M-Pesa Lens backup.')
  if (typeof j.version !== 'number' || j.version > VERSION) throw new Error('This backup was made by a newer version of the app.')
  const parsed = typeof j.exportedAt === 'string' ? Date.parse(j.exportedAt) : NaN
  const exportedAt = isFinite(parsed) && parsed <= Date.now() + DAY_MS ? parsed : null

  if (j.encrypted === true) {
    if (!passphrase) throw new BackupPasswordNeeded(false)
    if (!str(j.salt, 100) || !str(j.iv, 100) || typeof j.data !== 'string' || typeof j.iterations !== 'number') {
      throw new Error('This file is not a valid backup.')
    }
    const iterations = Math.min(Math.max(j.iterations, 10_000), 2_000_000)
    let plain: ArrayBuffer
    try {
      const key = await deriveKey(passphrase, unb64(j.salt), iterations)
      plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(j.iv) as BufferSource }, key, unb64(j.data) as BufferSource)
    } catch {
      throw new BackupPasswordNeeded(true)
    }
    return { ...cleanPayload(JSON.parse(new TextDecoder().decode(plain))), exportedAt }
  }
  return { ...cleanPayload(j), exportedAt }
}
