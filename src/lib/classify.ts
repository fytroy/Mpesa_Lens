import type { FeeType, Kind } from './types'

export interface Classified {
  kind: Kind
  feeType?: FeeType
  party: string
}

/** Pull the counterparty out of an M-Pesa "Details" string. */
export function extractParty(details: string): string {
  let s = details.replace(/\s+/g, ' ').trim()
  const m = s.match(/\b(?:to|from)\b\s*-?\s*(.+)$/i)
  if (m) s = m[1]
  s = s.replace(/\s+Acc(?:ount)?\.?\s.*$/i, '').trim()
  const num = s.match(/^(\d{4,8})\s*-\s*(.+)$/)
  if (num) s = `${num[2].trim()} #${num[1]}`
  return s.toUpperCase().slice(0, 60) || 'UNKNOWN'
}

function feeTypeOf(d: string): FeeType {
  if (/overdraft|fuliza|\bod\b/.test(d)) return 'fuliza'
  if (/withdraw/.test(d)) return 'withdraw'
  if (/pay ?bill/.test(d)) return 'paybill'
  if (/merchant|till|buy goods/.test(d)) return 'till'
  if (/transfer|send/.test(d)) return 'send'
  return 'other'
}

/**
 * Classify one statement row. `hasIn`/`hasOut` come from the amount columns so
 * ambiguous rows still land on the right side.
 */
export function classify(details: string, hasIn: boolean, hasOut: boolean): Classified {
  const d = details.toLowerCase()
  const party = extractParty(details)

  if (/overdraft of credit party|fuliza.*(draw|disburs)/.test(d)) return { kind: 'fuliza_draw', party: 'FULIZA' }
  if (/od loan repayment|fuliza.*repay|overdraw/.test(d)) return { kind: 'fuliza_repay', party: 'FULIZA' }
  if (/(overdraft|fuliza).*(charge|fee)|(charge|fee).*(overdraft|fuliza)/.test(d))
    return { kind: 'fee', feeType: 'fuliza', party: 'FULIZA FEE' }
  if (/charge|\bfee\b|excise duty/.test(d)) return { kind: 'fee', feeType: feeTypeOf(d), party: 'FEE' }
  if (/reversal/.test(d)) return { kind: 'reversal', party }

  if (/m-?shwari|kcb.?m-?pesa|lock savings|\bmali\b|ziidi|okoa|stanbic.*pay|mmf/.test(d)) {
    return { kind: hasIn && !hasOut ? 'savings_out' : 'savings_in', party }
  }
  if (/deposit of funds at agent|cash deposit|agent deposit/.test(d)) return { kind: 'deposit', party }
  if (/withdraw/.test(d)) return { kind: 'withdraw', party }
  if (/airtime|bundle|data purchase/.test(d)) return { kind: 'airtime', party: 'SAFARICOM AIRTIME' }
  if (/pay ?bill/.test(d)) return { kind: 'paybill', party }
  if (/merchant payment|buy goods|lipa na|till|small business/.test(d)) return { kind: 'till', party }
  if (/customer transfer to|sent to|send money|transfer to|customer payment to/.test(d)) return { kind: 'send', party }
  if (
    /funds received|received from|transfer from|business payment from|salary|promotion payment|customer transfer from|payment from/.test(
      d,
    )
  )
    return { kind: 'income', party }

  if (hasIn && !hasOut) return { kind: 'other_in', party }
  return { kind: 'other_out', party }
}

export const INFLOW_KINDS: Kind[] = ['income', 'deposit', 'other_in', 'reversal']
