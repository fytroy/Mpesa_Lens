export type Kind =
  | 'income'
  | 'deposit'
  | 'send'
  | 'paybill'
  | 'till'
  | 'withdraw'
  | 'airtime'
  | 'fuliza_draw'
  | 'fuliza_repay'
  | 'savings_in'
  | 'savings_out'
  | 'fee'
  | 'reversal'
  | 'other_in'
  | 'other_out'

export const KINDS: Kind[] = [
  'income',
  'deposit',
  'send',
  'paybill',
  'till',
  'withdraw',
  'airtime',
  'fuliza_draw',
  'fuliza_repay',
  'savings_in',
  'savings_out',
  'fee',
  'reversal',
  'other_in',
  'other_out',
]
export const FEE_TYPES: FeeType[] = ['send', 'withdraw', 'paybill', 'till', 'fuliza', 'other']

export type FeeType ='send' | 'withdraw' | 'paybill' | 'till' | 'fuliza' | 'other'

export interface Txn {
  /** Stable de-duplication key (receipt + time + details + amounts). */
  id: string
  receipt: string
  /** Epoch ms. */
  time: number
  details: string
  status: string
  amountIn: number
  amountOut: number
  balance: number | null
  kind: Kind
  feeType?: FeeType
  /** Normalised counterparty (merchant / person / paybill). */
  party: string
}

export interface ParseResult {
  txns: Txn[]
  warnings: string[]
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
