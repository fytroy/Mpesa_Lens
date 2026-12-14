import { describe, expect, it } from 'vitest'
import { BackupPasswordNeeded, createBackup, isEncryptedBackup, readBackup } from '../src/lib/backup'
import { demoCsv } from '../src/lib/demo'
import { parseCsvStatement } from '../src/lib/parse'

const txns = parseCsvStatement(demoCsv(Date.UTC(2026, 11, 10), 3)).txns
const overrides = { 'NAIVAS SUPERMARKET #600100': 'Shopping' }

describe('backup', () => {
  it('round-trips a plain backup exactly', async () => {
    const text = await createBackup({ txns, overrides })
    expect(isEncryptedBackup(text)).toBe(false)
    const back = await readBackup(text)
    expect(back.txns).toEqual(txns)
    expect(back.overrides).toEqual(overrides)
    expect(Math.abs((back.exportedAt ?? 0) - Date.now())).toBeLessThan(5_000)
  })

  it('round-trips an encrypted backup and hides the data', async () => {
    const text = await createBackup({ txns, overrides }, 'correct horse battery')
    expect(isEncryptedBackup(text)).toBe(true)
    expect(text).not.toContain('NAIVAS')
    expect(text).not.toContain('SKYLINE')
    const back = await readBackup(text, 'correct horse battery')
    expect(back.txns).toEqual(txns)
    expect(back.overrides).toEqual(overrides)
  })

  it('asks for a passphrase, and rejects a wrong one', async () => {
    const text = await createBackup({ txns, overrides }, 'right-pass-123')
    await expect(readBackup(text)).rejects.toMatchObject({ wrong: false })
    await expect(readBackup(text, 'wrong-pass-123')).rejects.toBeInstanceOf(BackupPasswordNeeded)
    await expect(readBackup(text, 'wrong-pass-123')).rejects.toMatchObject({ wrong: true })
  })

  it('detects tampering with encrypted data', async () => {
    const j = JSON.parse(await createBackup({ txns, overrides }, 'right-pass-123'))
    j.data = j.data.slice(0, -8) + (j.data.endsWith('AAAAAAAA') ? 'BBBBBBBB' : 'AAAAAAAA')
    await expect(readBackup(JSON.stringify(j), 'right-pass-123')).rejects.toBeInstanceOf(BackupPasswordNeeded)
  })

  it('rejects files that are not backups', async () => {
    await expect(readBackup('not json')).rejects.toThrow(/not a valid backup/)
    await expect(readBackup(JSON.stringify({ hello: 1 }))).rejects.toThrow(/not an M-Pesa Lens backup/)
    await expect(readBackup(JSON.stringify({ app: 'mpesa-lens', version: 99, txns: [] }))).rejects.toThrow(/newer version/)
    await expect(readBackup(JSON.stringify({ app: 'mpesa-lens', version: 1, txns: 'x' }))).rejects.toThrow(/not a valid backup/)
  })

  it('refuses damaged transactions instead of importing them half-way', async () => {
    const bad = { ...txns[0], amountOut: -5 }
    await expect(readBackup(JSON.stringify({ app: 'mpesa-lens', version: 1, txns: [bad] }))).rejects.toThrow(/damaged/)
    const badKind = { ...txns[0], kind: 'hacker' }
    await expect(readBackup(JSON.stringify({ app: 'mpesa-lens', version: 1, txns: [badKind] }))).rejects.toThrow(/damaged/)
  })

  it('drops unknown fields so a crafted file cannot smuggle data into the store', async () => {
    const sneaky = { ...txns[0], __proto__x: 'y', extra: { a: 1 } }
    const back = await readBackup(JSON.stringify({ app: 'mpesa-lens', version: 1, txns: [sneaky], overrides: { a: 'b', c: 5 } }))
    expect(Object.keys(back.txns[0]).sort()).toEqual(
      ['amountIn', 'amountOut', 'balance', 'details', 'feeType', 'id', 'kind', 'party', 'receipt', 'status', 'time'].sort(),
    )
    expect(back.overrides).toEqual({ a: 'b' })
  })
})
