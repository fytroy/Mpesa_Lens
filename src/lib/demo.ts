/**
 * Synthetic statement generator so the app can be tried without real data.
 * Tariffs here are illustrative only, not Safaricom's published rates.
 */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}

interface Row {
  receipt: string
  time: number
  details: string
  inn: number
  out: number
}

const sendFee = (a: number) => (a <= 100 ? 0 : a <= 500 ? 7 : a <= 1000 ? 13 : a <= 1500 ? 23 : a <= 2500 ? 33 : a <= 3500 ? 53 : a <= 5000 ? 57 : 78)
const wdFee = (a: number) => (a <= 100 ? 11 : a <= 2500 ? 29 : a <= 3500 ? 52 : a <= 5000 ? 69 : 87)

export function demoCsv(endMs = Date.now(), months = 6): string {
  const r = rng(42)
  const rows: Row[] = []
  const eat = (ms: number) => new Date(ms + 3 * 3600_000)
  const end = eat(endMs)
  const startY = end.getUTCFullYear()
  const startM = end.getUTCMonth() - (months - 1)
  let n = 0
  const code = () => {
    n++
    const abc = 'QWERTYUPASDFGHJKLZXCVBNM'
    let s = 'S'
    let x = n * 7919 + 13
    for (let i = 0; i < 9; i++) {
      s += i % 3 === 2 ? (x % 10).toString() : abc[x % abc.length]
      x = Math.floor(x / 3) + 17 + i
    }
    return s.slice(0, 10)
  }
  const at = (y: number, m: number, d: number, h = 9 + Math.floor(r() * 11), mi = Math.floor(r() * 60)) =>
    Date.UTC(y, m, d, h - 3, mi, Math.floor(r() * 60))
  const add = (time: number, details: string, inn: number, out: number) => {
    if (time > endMs) return
    rows.push({ receipt: code(), time, details, inn, out })
  }
  const withFee = (time: number, details: string, out: number, feeLabel: string, fee: number) => {
    if (time > endMs) return
    const receipt = code()
    rows.push({ receipt, time, details, inn: 0, out })
    if (fee > 0) rows.push({ receipt, time, details: feeLabel, inn: 0, out: fee })
  }

  for (let i = 0; i < months; i++) {
    const y = startY + Math.floor((startM + i) / 12)
    const m = (((startM + i) % 12) + 12) % 12
    const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()

    add(at(y, m, Math.min(28, dim), 8), 'Salary Payment from ACME LTD', 78000, 0)
    if (r() < 0.6) add(at(y, m, 14), 'Funds received from 2547****318 - JOY W', Math.round(1000 + r() * 4000), 0)

    // recurring
    withFee(at(y, m, 1, 7), 'Pay Bill to 4012345 - SKYLINE APARTMENTS Acc. A12', 18000, 'Pay Bill Charge', 0)
    withFee(at(y, m, 3), 'Pay Bill to 888880 - KPLC PREPAID Acc. 0123456', 2000 + Math.round(r() * 100), 'Pay Bill Charge', 0)
    withFee(at(y, m, 5), 'Pay Bill to 247247 - NETFLIX Acc. 99', 1100, 'Pay Bill Charge', 0)
    withFee(at(y, m, 9), 'Merchant Payment to 551122 - FITZONE GYM', 3500, 'Pay Merchant Charge', 0)
    for (let w = 0; w < 4; w++) add(at(y, m, 2 + w * 7), 'Customer Airtime Purchase', 0, 100)

    // groceries & transport
    for (let k = 0; k < 9; k++)
      withFee(at(y, m, 1 + Math.floor(r() * dim)), 'Merchant Payment to 600100 - NAIVAS SUPERMARKET', Math.round(600 + r() * 3200), 'Pay Merchant Charge', 0)
    for (let k = 0; k < 7; k++)
      withFee(at(y, m, 1 + Math.floor(r() * dim)), 'Pay Bill to 898998 - UBER KENYA Acc. T1', Math.round(250 + r() * 900), 'Pay Bill Charge', 0)
    for (let k = 0; k < 3; k++)
      withFee(at(y, m, 1 + Math.floor(r() * dim)), 'Merchant Payment to 700200 - TOTALENERGIES RUIRU', Math.round(1500 + r() * 2000), 'Pay Merchant Charge', 0)

    // people & cash
    for (let k = 0; k < 6; k++) {
      const a = Math.round(200 + r() * 1800)
      withFee(at(y, m, 1 + Math.floor(r() * dim)), 'Customer Transfer to - 2547****772 MARY K', a, 'Customer Transfer of Funds Charge', sendFee(a))
    }
    for (let k = 0; k < 2; k++) {
      const a = [2000, 3000, 5000][Math.floor(r() * 3)]
      withFee(at(y, m, 1 + Math.floor(r() * dim)), 'Customer Withdrawal At Agent - 254411 - KAMAU AGENT', a, 'Withdrawal Charge', wdFee(a))
    }
    // betting, occasionally
    if (r() < 0.7) for (let k = 0; k < 3; k++)
      withFee(at(y, m, 1 + Math.floor(r() * dim)), 'Pay Bill to 290290 - BETIKA Acc. 07xxxxx', Math.round(100 + r() * 400), 'Pay Bill Charge', 0)

    // Fuliza at month end
    if (i % 2 === 1 || r() < 0.3) {
      const draw = [500, 1000, 1500][Math.floor(r() * 3)]
      const d = Math.min(dim - 1, 25)
      add(at(y, m, d, 18), 'OverDraft of Credit Party', draw, 0)
      add(at(y, m, d, 18, 1), 'Fuliza M-PESA Access Fee Charge', 0, Math.round(draw * 0.01 + 8))
      add(at(y, m, Math.min(28, dim), 9, 5), 'OD Loan Repayment to 232323 - M-PESA Overdraw', 0, draw + Math.round(draw * 0.01 + 8))
    }
  }

  rows.sort((a, b) => b.time - a.time)
  // Balances are computed forward in time, ending at a plausible figure.
  const chrono = [...rows].reverse()
  let bal = 9000
  const balMap = new Map<Row, number>()
  for (const x of chrono) {
    bal = Math.max(0, bal + x.inn - x.out)
    balMap.set(x, bal)
  }
  const lines = ['Receipt No,Completion Time,Details,Transaction Status,Paid In,Withdrawn,Balance']
  const fmt = (ms: number) => {
    const d = eat(ms)
    const p = (v: number) => String(v).padStart(2, '0')
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`
  }
  for (const x of rows) {
    lines.push(
      [x.receipt, fmt(x.time), `"${x.details}"`, 'Completed', x.inn ? x.inn.toFixed(2) : '', x.out ? x.out.toFixed(2) : '', balMap.get(x)!.toFixed(2)].join(','),
    )
  }
  return lines.join('\n')
}
