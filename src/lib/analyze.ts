import type { FeeType, Kind, Txn } from './types'

export const CATEGORIES = [
  'Bills & utilities',
  'Rent & housing',
  'Food & groceries',
  'Transport & fuel',
  'Airtime & data',
  'Entertainment',
  'Betting',
  'Health',
  'Education',
  'Shopping',
  'Cash withdrawals',
  'Sent to people',
  'Other',
] as const
export type Category = (typeof CATEGORIES)[number]

const RULES: [RegExp, Category][] = [
  [/kplc|kenya power|water|nairobi city|zuku|faiba|wananchi|safaricom home|gotv|dstv|startimes/i, 'Bills & utilities'],
  [/rent|landlord|property|estate|apartments?|housing/i, 'Rent & housing'],
  [/naivas|quickmart|carrefour|chandarana|supermarket|butchery|java|kfc|pizza|restaurant|cafe|chicken|glovo|food|bakery|market|mama mboga/i, 'Food & groceries'],
  [/uber|bolt|little|matatu|fuel|shell|rubis|total ?energies|petrol|station|parking|sgr|kenya airways/i, 'Transport & fuel'],
  [/airtime|safaricom data|bundle/i, 'Airtime & data'],
  [/netflix|showmax|spotify|youtube|apple|google|prime|cinema|gym|fitness|dstv/i, 'Entertainment'],
  [/sportpesa|betika|odibets|1xbet|mozzart|betway|bet|casino|jackpot|lotto|gal sport/i, 'Betting'],
  [/pharmacy|hospital|clinic|chemist|sha\b|nhif|dental|lab|medic/i, 'Health'],
  [/school|university|college|academy|tuition|helb|kcse|exam/i, 'Education'],
  [/jumia|kilimall|shop|store|mall|fashion|hardware|electronics|boutique/i, 'Shopping'],
]

export function categorise(t: Txn, overrides: Record<string, string>): Category {
  const o = overrides[t.party]
  if (o && (CATEGORIES as readonly string[]).includes(o)) return o as Category
  for (const [re, cat] of RULES) if (re.test(t.party)) return cat
  switch (t.kind) {
    case 'withdraw':
      return 'Cash withdrawals'
    case 'send':
      return 'Sent to people'
    case 'airtime':
      return 'Airtime & data'
    case 'paybill':
      return 'Bills & utilities'
    case 'till':
      return 'Shopping'
    default:
      return 'Other'
  }
}

const SPEND_KINDS: Kind[] = ['send', 'paybill', 'till', 'withdraw', 'airtime', 'other_out']
const INCOME_KINDS: Kind[] = ['income', 'deposit', 'other_in', 'reversal']

export const completed = (t: Txn) => /completed|success/i.test(t.status)
export const monthKey = (ms: number) => {
  const d = new Date(ms + 3 * 3600_000) // EAT
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
const dayMs = 86_400_000

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
const median = (xs: number[]) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export interface MonthRow {
  month: string
  income: number
  spend: number
  fees: number
  fulizaDrawn: number
}
export interface PartyRow {
  party: string
  category: Category
  total: number
  count: number
  avg: number
}
export interface Recurring {
  party: string
  category: Category
  cadence: 'weekly' | 'every 2 weeks' | 'monthly'
  periodDays: number
  typical: number
  count: number
  last: number
  next: number
  perYear: number
}
export interface FeeSummary {
  total: number
  pctOfSpend: number
  byType: { type: FeeType; total: number; count: number }[]
  /** Fees paid on small send-money amounts, where a Till/Paybill alternative may be cheaper. */
  smallSendFees: number
}
export interface FulizaSummary {
  drawn: number
  repaid: number
  draws: number
  fees: number
  feePer1000: number
  monthsUsed: number
  monthsTotal: number
  /** Money still owed according to draws minus repayments in this window. */
  outstanding: number
}
export interface Anomaly {
  txn: Txn
  why: string
}
export interface Forecast {
  balanceNow: number | null
  recurringDue: number
  variable: number
  expectedIncome: number
  projected: number | null
  basisDays: number
}
export interface Analysis {
  from: number
  to: number
  days: number
  income: number
  spend: number
  fees: number
  net: number
  months: MonthRow[]
  categories: { category: Category; total: number; share: number }[]
  parties: PartyRow[]
  weekday: number[]
  fees_: FeeSummary
  fuliza: FulizaSummary
  recurring: Recurring[]
  anomalies: Anomaly[]
  forecast: Forecast
  insights: string[]
}

export function analyze(all: Txn[], overrides: Record<string, string> = {}, now = Date.now()): Analysis | null {
  const txns = all.filter(completed).sort((a, b) => a.time - b.time)
  if (!txns.length) return null
  const from = txns[0].time
  const to = txns[txns.length - 1].time
  const days = Math.max(1, Math.round((to - from) / dayMs) + 1)

  const spendTx = txns.filter((t) => SPEND_KINDS.includes(t.kind) && t.amountOut > 0)
  const incomeTx = txns.filter((t) => INCOME_KINDS.includes(t.kind) && t.amountIn > 0)
  const feeTx = txns.filter((t) => t.kind === 'fee')

  const income = sum(incomeTx.map((t) => t.amountIn))
  const spend = sum(spendTx.map((t) => t.amountOut))
  const fees = sum(feeTx.map((t) => t.amountOut))

  // Months
  const mm = new Map<string, MonthRow>()
  const row = (m: string) => {
    let r = mm.get(m)
    if (!r) mm.set(m, (r = { month: m, income: 0, spend: 0, fees: 0, fulizaDrawn: 0 }))
    return r
  }
  for (const t of incomeTx) row(monthKey(t.time)).income += t.amountIn
  for (const t of spendTx) row(monthKey(t.time)).spend += t.amountOut
  for (const t of feeTx) row(monthKey(t.time)).fees += t.amountOut
  for (const t of txns) if (t.kind === 'fuliza_draw') row(monthKey(t.time)).fulizaDrawn += t.amountIn
  const months = [...mm.values()].sort((a, b) => a.month.localeCompare(b.month))

  // Categories & parties
  const catTotals = new Map<Category, number>()
  const pm = new Map<string, { total: number; count: number; cat: Category }>()
  for (const t of spendTx) {
    const c = categorise(t, overrides)
    catTotals.set(c, (catTotals.get(c) ?? 0) + t.amountOut)
    const p = pm.get(t.party) ?? { total: 0, count: 0, cat: c }
    p.total += t.amountOut
    p.count++
    pm.set(t.party, p)
  }
  const categories = [...catTotals.entries()]
    .map(([category, total]) => ({ category, total, share: spend ? total / spend : 0 }))
    .sort((a, b) => b.total - a.total)
  const parties: PartyRow[] = [...pm.entries()]
    .map(([party, v]) => ({ party, category: v.cat, total: v.total, count: v.count, avg: v.total / v.count }))
    .sort((a, b) => b.total - a.total)

  // Weekday spend (Mon..Sun)
  const weekday = Array(7).fill(0) as number[]
  for (const t of spendTx) weekday[(new Date(t.time + 3 * 3600_000).getUTCDay() + 6) % 7] += t.amountOut

  // Fees
  const ft = new Map<FeeType, { total: number; count: number }>()
  for (const t of feeTx) {
    const k = t.feeType ?? 'other'
    const v = ft.get(k) ?? { total: 0, count: 0 }
    v.total += t.amountOut
    v.count++
    ft.set(k, v)
  }
  const smallSend = sum(
    txns
      .filter((t) => t.kind === 'send' && t.amountOut > 100 && t.amountOut <= 1000)
      .map((send) => {
        const f = feeTx.find((x) => x.receipt === send.receipt && x.feeType === 'send')
        return f ? f.amountOut : 0
      }),
  )
  const fees_: FeeSummary = {
    total: fees,
    pctOfSpend: spend ? fees / spend : 0,
    byType: [...ft.entries()].map(([type, v]) => ({ type, ...v })).sort((a, b) => b.total - a.total),
    smallSendFees: smallSend,
  }

  // Fuliza
  const draws = txns.filter((t) => t.kind === 'fuliza_draw')
  const repays = txns.filter((t) => t.kind === 'fuliza_repay')
  const fFees = sum(feeTx.filter((t) => t.feeType === 'fuliza').map((t) => t.amountOut))
  const drawn = sum(draws.map((t) => t.amountIn))
  const repaid = sum(repays.map((t) => t.amountOut))
  const fuliza: FulizaSummary = {
    drawn,
    repaid,
    draws: draws.length,
    fees: fFees,
    feePer1000: drawn ? (fFees / drawn) * 1000 : 0,
    monthsUsed: new Set(draws.map((t) => monthKey(t.time))).size,
    monthsTotal: months.length,
    outstanding: Math.max(0, drawn - repaid),
  }

  const recurring = detectRecurring(spendTx, overrides)
  const anomalies = findAnomalies(spendTx)
  const forecast = makeForecast(txns, spendTx, incomeTx, recurring, to, now)
  const insights = makeInsights({ income, spend, fees, fees_, fuliza, recurring, categories, parties, days, months })

  return {
    from,
    to,
    days,
    income,
    spend,
    fees,
    net: income - spend - fees,
    months,
    categories,
    parties,
    weekday,
    fees_,
    fuliza,
    recurring,
    anomalies,
    forecast,
    insights,
  }
}

function detectRecurring(spendTx: Txn[], overrides: Record<string, string>): Recurring[] {
  const byParty = new Map<string, Txn[]>()
  for (const t of spendTx) {
    if (t.kind === 'withdraw' || t.kind === 'other_out') continue
    const a = byParty.get(t.party) ?? []
    a.push(t)
    byParty.set(t.party, a)
  }
  const out: Recurring[] = []
  for (const [party, list] of byParty) {
    if (list.length < 3) continue
    const amounts = list.map((t) => t.amountOut)
    const typical = median(amounts)
    const similar = list.filter((t) => Math.abs(t.amountOut - typical) <= typical * 0.12)
    if (similar.length < 3 || similar.length / list.length < 0.6) continue
    const gaps: number[] = []
    for (let i = 1; i < similar.length; i++) gaps.push((similar[i].time - similar[i - 1].time) / dayMs)
    const med = median(gaps)
    const mean = sum(gaps) / gaps.length
    const sd = Math.sqrt(sum(gaps.map((g) => (g - mean) ** 2)) / gaps.length)
    if (mean === 0 || sd / mean > 0.35) continue
    let cadence: Recurring['cadence'] | null = null
    let period = 0
    if (med >= 6 && med <= 8) [cadence, period] = ['weekly', 7]
    else if (med >= 12 && med <= 16) [cadence, period] = ['every 2 weeks', 14]
    else if (med >= 26 && med <= 35) [cadence, period] = ['monthly', 365 / 12]
    if (!cadence) continue
    const last = similar[similar.length - 1]
    out.push({
      party,
      category: categorise(last, overrides),
      cadence,
      periodDays: period,
      typical,
      count: similar.length,
      last: last.time,
      next: last.time + med * dayMs,
      perYear: typical * (365 / period),
    })
  }
  return out.sort((a, b) => b.perYear - a.perYear)
}

function findAnomalies(spendTx: Txn[]): Anomaly[] {
  const logs = spendTx.filter((t) => t.amountOut > 0).map((t) => Math.log(t.amountOut))
  if (logs.length < 20) return []
  const mean = sum(logs) / logs.length
  const sd = Math.sqrt(sum(logs.map((l) => (l - mean) ** 2)) / logs.length)
  const count = new Map<string, number>()
  for (const t of spendTx) count.set(t.party, (count.get(t.party) ?? 0) + 1)
  const out: Anomaly[] = []
  for (const t of spendTx) {
    if (sd === 0) break
    const z = (Math.log(t.amountOut) - mean) / sd
    if (z >= 2.2 && (count.get(t.party) ?? 0) <= 2) {
      out.push({ txn: t, why: `Large for you (${z.toFixed(1)}σ above your usual) and a rare counterparty` })
    }
  }
  return out.sort((a, b) => b.txn.amountOut - a.txn.amountOut).slice(0, 5)
}

function makeForecast(
  txns: Txn[],
  spendTx: Txn[],
  incomeTx: Txn[],
  recurring: Recurring[],
  lastTime: number,
  now: number,
): Forecast {
  const anchor = Math.min(now, lastTime + 7 * dayMs) // forecast from end of statement
  const windowDays = 60
  const since = lastTime - windowDays * dayMs
  const recurParties = new Set(recurring.map((r) => r.party))
  const variableTx = spendTx.filter((t) => t.time >= since && !recurParties.has(t.party))
  const basisDays = Math.max(1, Math.min(windowDays, (lastTime - txns[0].time) / dayMs))
  const variable = (sum(variableTx.map((t) => t.amountOut)) / basisDays) * 30
  const recurringDue = sum(
    recurring
      .map((r) => {
        let n = 0
        for (let t = r.next; t <= anchor + 30 * dayMs; t += r.periodDays * dayMs) if (t > anchor) n++
        return n * r.typical
      }),
  )
  const recentIncome = incomeTx.filter((t) => t.time >= since)
  const expectedIncome = (sum(recentIncome.map((t) => t.amountIn)) / basisDays) * 30
  const bal = [...txns].reverse().find((t) => t.balance !== null)?.balance ?? null
  return {
    balanceNow: bal,
    recurringDue,
    variable,
    expectedIncome,
    projected: bal === null ? null : bal + expectedIncome - variable - recurringDue,
    basisDays: Math.round(basisDays),
  }
}

const k = (n: number) => 'KSh ' + Math.round(n).toLocaleString('en-KE')

function makeInsights(a: {
  income: number
  spend: number
  fees: number
  fees_: FeeSummary
  fuliza: FulizaSummary
  recurring: Recurring[]
  categories: { category: Category; total: number; share: number }[]
  parties: PartyRow[]
  days: number
  months: MonthRow[]
}): string[] {
  const out: string[] = []
  if (a.fees > 0) {
    const top = a.fees_.byType[0]
    out.push(
      `Fees took ${k(a.fees)} (${(a.fees_.pctOfSpend * 100).toFixed(1)}% of spend). Biggest source: ${top.type} charges at ${k(top.total)}.`,
    )
  }
  if (a.fees_.smallSendFees > 0)
    out.push(`${k(a.fees_.smallSendFees)} went on fees for send-money transfers of KSh 100 – 1,000.`)
  if (a.fuliza.draws > 0)
    out.push(
      `Fuliza: you borrowed ${k(a.fuliza.drawn)} across ${a.fuliza.draws} draws and paid ${k(a.fuliza.fees)} in fees. You used it in ${a.fuliza.monthsUsed} of ${a.fuliza.monthsTotal} months.`,
    )
  if (a.recurring.length)
    out.push(
      `${a.recurring.length} recurring payment${a.recurring.length > 1 ? 's' : ''} add up to about ${k(
        a.recurring.reduce((s, r) => s + r.perYear, 0),
      )} a year.`,
    )
  if (a.categories[0])
    out.push(`${a.categories[0].category} is your largest category at ${(a.categories[0].share * 100).toFixed(0)}% of spend.`)
  const bet = a.categories.find((c) => c.category === 'Betting')
  if (bet) out.push(`Betting payments total ${k(bet.total)} in this period.`)
  const lastTwo = a.months.slice(-3, -1) // ignore possibly partial last month
  if (lastTwo.length === 2 && lastTwo[0].spend > 0) {
    const ch = (lastTwo[1].spend - lastTwo[0].spend) / lastTwo[0].spend
    if (Math.abs(ch) > 0.15)
      out.push(`Spend ${ch > 0 ? 'rose' : 'fell'} ${Math.abs(ch * 100).toFixed(0)}% from ${lastTwo[0].month} to ${lastTwo[1].month}.`)
  }
  return out
}
