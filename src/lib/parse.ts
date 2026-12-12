import { classify } from './classify'
import type { ParseResult, Txn } from './types'

export function parseAmount(s: string | undefined): number {
  if (!s) return 0
  const neg = /^\(.*\)$/.test(s.trim()) || s.trim().startsWith('-')
  const n = parseFloat(s.replace(/[^0-9.]/g, ''))
  if (!isFinite(n)) return 0
  return neg ? -n : n
}

/** "2024-05-12 14:23:11" or "12/05/2024 14:23" → epoch ms, treated as East Africa Time. */
export function parseTime(s: string): number | null {
  const t = s.trim()
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/)
  if (m) return Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}+03:00`)
  m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/)
  if (m) {
    const p = (x: string) => x.padStart(2, '0')
    return Date.parse(`${m[3]}-${p(m[2])}-${p(m[1])}T${p(m[4])}:${m[5]}:${m[6] ?? '00'}+03:00`)
  }
  return null
}

function makeId(r: string, time: number, details: string, inn: number, out: number, bal: number | null) {
  return `${r}|${time}|${details}|${inn}|${out}|${bal ?? ''}`
}

interface RawRow {
  receipt: string
  time: number
  details: string
  status: string
  amountIn: number
  amountOut: number
  balance: number | null
  /** true when the source had no explicit in/out split and we must infer it. */
  ambiguous: boolean
}

function build(raw: RawRow): Txn {
  const c = classify(raw.details, raw.amountIn > 0, raw.amountOut > 0)
  return {
    id: makeId(raw.receipt, raw.time, raw.details, raw.amountIn, raw.amountOut, raw.balance),
    receipt: raw.receipt,
    time: raw.time,
    details: raw.details,
    status: raw.status,
    amountIn: raw.amountIn,
    amountOut: raw.amountOut,
    balance: raw.balance,
    kind: c.kind,
    feeType: c.feeType,
    party: c.party,
  }
}

const IN_HINT = /received|deposit|salary|overdraft of credit|promotion|reversal|payment from|transfer from|business payment from/i

/**
 * Rows from PDF text carry one amount + balance. Work out the direction from the
 * balance movement against the previous completed row (chronologically).
 */
function resolveDirections(rows: RawRow[]): void {
  const chrono = [...rows].sort((a, b) => a.time - b.time)
  let prev: number | null = null
  for (const r of chrono) {
    if (!r.ambiguous) {
      if (/completed|success/i.test(r.status) && r.balance !== null) prev = r.balance
      continue
    }
    const amt = r.amountIn || r.amountOut
    let goesIn: boolean
    if (prev !== null && r.balance !== null && Math.abs(r.balance - prev) > 0.004) {
      goesIn = r.balance > prev
    } else {
      goesIn = IN_HINT.test(r.details)
    }
    r.amountIn = goesIn ? amt : 0
    r.amountOut = goesIn ? 0 : amt
    if (/completed|success/i.test(r.status) && r.balance !== null) prev = r.balance
  }
}

function dedupe(txns: Txn[]): Txn[] {
  const seen = new Set<string>()
  const out: Txn[] = []
  for (const t of txns) {
    if (seen.has(t.id)) continue
    seen.add(t.id)
    out.push(t)
  }
  return out
}

/* ------------------------------- CSV ------------------------------- */

export function splitCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"'
        i++
      } else if (ch === '"') q = false
      else cur += ch
    } else if (ch === '"') q = true
    else if (ch === ',') {
      row.push(cur)
      cur = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cur)
      cur = ''
      if (row.some((c) => c.trim() !== '')) rows.push(row)
      row = []
    } else cur += ch
  }
  row.push(cur)
  if (row.some((c) => c.trim() !== '')) rows.push(row)
  return rows
}

export function parseCsvStatement(text: string): ParseResult {
  const warnings: string[] = []
  const rows = splitCsv(text.replace(/^﻿/, ''))
  const hi = rows.findIndex((r) => {
    const j = r.join('|').toLowerCase()
    return j.includes('receipt') && (j.includes('time') || j.includes('date'))
  })
  const col = { receipt: 0, time: 1, details: 2, status: 3, inn: 4, out: 5, bal: 6 }
  let hasSplit = true
  let start = 0
  if (hi >= 0) {
    start = hi + 1
    const h = rows[hi].map((c) => c.trim().toLowerCase())
    const find = (...keys: string[]) => h.findIndex((c) => keys.some((k) => c.includes(k)))
    const f = {
      receipt: find('receipt'),
      time: find('completion', 'time', 'date'),
      details: find('details', 'description'),
      status: find('status'),
      inn: find('paid in', 'credit', 'money in'),
      out: find('withdrawn', 'paid out', 'debit', 'money out'),
      bal: find('balance'),
    }
    for (const k of Object.keys(col) as (keyof typeof col)[]) if (f[k] >= 0) col[k] = f[k]
    hasSplit = f.inn >= 0 && f.out >= 0
  } else {
    warnings.push('No header row found; assumed the standard 7-column M-Pesa layout.')
  }

  const raws: RawRow[] = []
  let skipped = 0
  for (const r of rows.slice(start)) {
    const time = parseTime(r[col.time] ?? '')
    const receipt = (r[col.receipt] ?? '').trim()
    if (time === null || !receipt) {
      skipped++
      continue
    }
    const details = (r[col.details] ?? '').replace(/\s+/g, ' ').trim()
    const status = (r[col.status] ?? 'Completed').trim() || 'Completed'
    const balRaw = r[col.bal]
    const balance = balRaw && balRaw.trim() !== '' ? parseAmount(balRaw) : null
    if (hasSplit) {
      const inn = Math.abs(parseAmount(r[col.inn]))
      const out = Math.abs(parseAmount(r[col.out]))
      raws.push({ receipt, time, details, status, amountIn: inn, amountOut: out, balance, ambiguous: false })
    } else {
      const amt = Math.abs(parseAmount(r[col.inn] ?? r[col.out]))
      raws.push({ receipt, time, details, status, amountIn: amt, amountOut: 0, balance, ambiguous: true })
    }
  }
  if (skipped) warnings.push(`${skipped} line(s) were not transactions and were skipped.`)
  resolveDirections(raws)
  return { txns: dedupe(raws.map(build)), warnings }
}

/* ------------------------------- PDF text ------------------------------- */

const START = /^([A-Z0-9]{10})\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})\s+(.*)$/
const TAIL =
  /^(.*?)\s+(Completed|Failed|Cancelled|Pending|Reversed)\s+(-?[\d,]+\.\d{2})(?:\s+(-?[\d,]+\.\d{2}))?(?:\s+(-?[\d,]+\.\d{2}))?\s*(.*)$/i
const NOISE = /^(page\s+\d+|receipt no|detailed statement|statement verification|disclaimer|customer name|mobile number|statement period|request date|summary|transaction type|paid in|withdrawn|total)/i

/** Parse text lines extracted from a Safaricom M-Pesa statement PDF. */
export function parseStatementLines(lines: string[]): ParseResult {
  const warnings: string[] = []
  const blocks: string[] = []
  let cur: string | null = null
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim()
    if (!line) continue
    if (START.test(line)) {
      if (cur) blocks.push(cur)
      cur = line
    } else if (cur && !NOISE.test(line)) {
      cur += ' ' + line
    }
  }
  if (cur) blocks.push(cur)

  const raws: RawRow[] = []
  let bad = 0
  for (const b of blocks) {
    const s = b.match(START)!
    const time = parseTime(s[2])
    const t = s[3].match(TAIL)
    if (time === null || !t) {
      bad++
      continue
    }
    const nums = [t[3], t[4], t[5]].filter((x): x is string => !!x).map(parseAmount)
    const details = `${t[1]} ${t[6] ?? ''}`.replace(/\s+/g, ' ').trim()
    const status = t[2]
    if (nums.length >= 3) {
      raws.push({
        receipt: s[1],
        time,
        details,
        status,
        amountIn: Math.abs(nums[0]),
        amountOut: Math.abs(nums[1]),
        balance: nums[2],
        ambiguous: false,
      })
    } else if (nums.length === 2) {
      raws.push({
        receipt: s[1],
        time,
        details,
        status,
        amountIn: Math.abs(nums[0]),
        amountOut: 0,
        balance: nums[1],
        ambiguous: true,
      })
    } else bad++
  }
  if (bad) warnings.push(`${bad} row(s) could not be read from the PDF.`)
  if (!raws.length) warnings.push('No transactions found. Is this a Safaricom M-Pesa statement?')
  resolveDirections(raws)
  return { txns: dedupe(raws.map(build)), warnings }
}
