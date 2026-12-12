import { describe, expect, it } from 'vitest'
import { analyze } from '../src/lib/analyze'
import { classify, extractParty } from '../src/lib/classify'
import { demoCsv } from '../src/lib/demo'
import { parseCsvStatement, parseStatementLines, parseTime } from '../src/lib/parse'

describe('classify', () => {
  it('maps common M-Pesa details to kinds', () => {
    expect(classify('Pay Bill to 888880 - KPLC PREPAID Acc. 0123', false, true).kind).toBe('paybill')
    expect(classify('Merchant Payment to 551122 - FITZONE GYM', false, true).kind).toBe('till')
    expect(classify('Customer Transfer to - 2547****772 MARY K', false, true).kind).toBe('send')
    expect(classify('Customer Transfer of Funds Charge', false, true)).toMatchObject({ kind: 'fee', feeType: 'send' })
    expect(classify('Withdrawal Charge', false, true)).toMatchObject({ kind: 'fee', feeType: 'withdraw' })
    expect(classify('OverDraft of Credit Party', true, false).kind).toBe('fuliza_draw')
    expect(classify('OD Loan Repayment to 232323 - M-PESA Overdraw', false, true).kind).toBe('fuliza_repay')
    expect(classify('Funds received from 2547****318 - JOY W', true, false).kind).toBe('income')
    expect(classify('Customer Withdrawal At Agent - 254411 - KAMAU', false, true).kind).toBe('withdraw')
  })
  it('extracts a clean counterparty', () => {
    expect(extractParty('Pay Bill to 888880 - KPLC PREPAID Acc. 0123456')).toBe('KPLC PREPAID #888880')
  })
})

describe('time parsing', () => {
  it('treats timestamps as East Africa Time', () => {
    expect(parseTime('2024-05-12 14:23:11')).toBe(Date.UTC(2024, 4, 12, 11, 23, 11))
  })
})

describe('CSV statement', () => {
  const csv = demoCsv(Date.UTC(2026, 11, 10), 6)
  const res = parseCsvStatement(csv)
  it('parses every row with no warnings', () => {
    expect(res.txns.length).toBeGreaterThan(200)
    expect(res.warnings).toEqual([])
  })
  it('de-duplicates when the same statement is imported twice', () => {
    const twice = parseCsvStatement(csv + '\n' + csv.split('\n').slice(1).join('\n'))
    expect(twice.txns.length).toBe(res.txns.length)
  })
  it('detects recurring payments, fees and Fuliza', () => {
    const a = analyze(res.txns, {}, Date.UTC(2026, 11, 10))!
    const names = a.recurring.map((r) => r.party)
    expect(names.some((n) => n.includes('SKYLINE'))).toBe(true)
    expect(names.some((n) => n.includes('NETFLIX'))).toBe(true)
    expect(names.some((n) => n.includes('KPLC'))).toBe(true)
    expect(a.fees).toBeGreaterThan(0)
    expect(a.fuliza.draws).toBeGreaterThan(0)
    expect(a.fuliza.fees).toBeGreaterThan(0)
    // 5 salaries land before the demo's end date (the 28th of the last month is cut off)
    expect(a.income).toBeGreaterThan(5 * 78_000)
    expect(a.categories.find((c) => c.category === 'Betting')).toBeTruthy()
  })
})

describe('PDF text rows', () => {
  const lines = [
    'Receipt No. Completion Time Details Transaction Status Paid In Withdrawn Balance',
    'SAB1CD2EF3 2024-05-03 09:15:00 Customer Transfer to - 2547****772 MARY K Completed 500.00 11,500.00',
    'SAB1CD2EF3 2024-05-03 09:15:00 Customer Transfer of Funds Charge Completed 7.00 11,993.00',
    'SAA9ZZ8YY7 2024-05-02 18:00:00 Funds received from 2547****318 JOY W',
    'Completed 2,000.00 12,000.00',
    'Page 1 of 3',
    'SAA0000001 2024-05-01 08:00:00 Pay Bill to 888880 - KPLC PREPAID Acc. 1 Completed 2,000.00 10,000.00',
  ]
  const { txns } = parseStatementLines(lines)
  it('reads rows, including ones wrapped over two lines', () => {
    expect(txns).toHaveLength(4)
  })
  it('infers direction from the balance movement', () => {
    const by = (r: string, d: string) => txns.find((t) => t.receipt === r && t.details.includes(d))!
    expect(by('SAA9ZZ8YY7', 'Funds').amountIn).toBe(2000)
    expect(by('SAB1CD2EF3', 'Customer Transfer to').amountOut).toBe(500)
    expect(by('SAA0000001', 'Pay Bill').amountOut).toBe(2000)
    expect(by('SAB1CD2EF3', 'Charge').kind).toBe('fee')
  })
})
