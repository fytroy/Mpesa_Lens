import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bars, HBars, Weekday, ksh, monthLabel } from './components/charts'
import { CATEGORIES, analyze, categorise, completed } from './lib/analyze'
import { demoCsv } from './lib/demo'
import { parseCsvStatement } from './lib/parse'
import { PasswordNeeded, parseFile } from './lib/pdf'
import { BackupPasswordNeeded, createBackup, readBackup } from './lib/backup'
import {
  loadLastBackup,
  loadOverrides,
  loadTxns,
  mergeTxns,
  saveLastBackup,
  saveOverrides,
  saveTxns,
  wipe,
} from './lib/store'
import type { Txn } from './lib/types'

const DAY = 86_400_000
const BACKUP_STALE_DAYS = 30

type Tab = 'overview' | 'spend' | 'fees' | 'recurring' | 'activity'
const TABS: [Tab, string][] = [
  ['overview', 'Overview'],
  ['spend', 'Spend'],
  ['fees', 'Fees'],
  ['recurring', 'Recurring'],
  ['activity', 'Activity'],
]

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Nairobi' })

export default function App() {
  const [txns, setTxns] = useState<Txn[]>([])
  const [overrides, setOverrides] = useState<Record<string, string>>({})
  const [ready, setReady] = useState(false)
  const [tab, setTab] = useState<Tab>('overview')
  const [busy, setBusy] = useState(false)
  const [notes, setNotes] = useState<string[]>([])
  const [pending, setPending] = useState<{ file: File; wrong: boolean } | null>(null)
  const [pendingRestore, setPendingRestore] = useState<{ file: File; wrong: boolean } | null>(null)
  const [lastBackup, setLastBackup] = useState<number | null>(null)
  const [showBackup, setShowBackup] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void (async () => {
      setTxns(await loadTxns())
      setOverrides(await loadOverrides())
      setLastBackup(await loadLastBackup())
      setReady(true)
    })()
  }, [])

  const addTxns = useCallback(
    async (incoming: Txn[], warnings: string[]) => {
      const merged = mergeTxns(txns, incoming)
      const added = merged.length - txns.length
      setTxns(merged)
      await saveTxns(merged)
      setNotes([`Added ${added} new transaction${added === 1 ? '' : 's'}.`, ...warnings])
    },
    [txns],
  )

  const importFile = useCallback(
    async (file: File, password?: string) => {
      setBusy(true)
      try {
        const res = await parseFile(file, password)
        setPending(null)
        await addTxns(res.txns, res.warnings)
      } catch (e) {
        if (e instanceof PasswordNeeded) setPending({ file, wrong: e.wrong })
        else setNotes([`Could not read ${file.name}: ${(e as Error).message}`])
      } finally {
        setBusy(false)
      }
    },
    [addTxns],
  )

  const restoreFile = useCallback(
    async (file: File, passphrase?: string) => {
      setBusy(true)
      try {
        const data = await readBackup(await file.text(), passphrase)
        setPendingRestore(null)
        const merged = mergeTxns(txns, data.txns)
        const added = merged.length - txns.length
        const nextOverrides = { ...data.overrides, ...overrides }
        setTxns(merged)
        setOverrides(nextOverrides)
        await saveTxns(merged)
        await saveOverrides(nextOverrides)
        if (data.exportedAt && (lastBackup === null || data.exportedAt > lastBackup)) {
          setLastBackup(data.exportedAt)
          await saveLastBackup(data.exportedAt)
        }
        setShowBackup(false)
        setNotes([`Restored backup: ${added} new transaction${added === 1 ? '' : 's'} added, ${data.txns.length - added} already here.`])
      } catch (e) {
        if (e instanceof BackupPasswordNeeded) setPendingRestore({ file, wrong: e.wrong })
        else setNotes([(e as Error).message])
      } finally {
        setBusy(false)
      }
    },
    [txns, overrides, lastBackup],
  )

  const exportBackup = async (passphrase?: string) => {
    setBusy(true)
    try {
      const json = await createBackup({ txns, overrides }, passphrase)
      const name = `mpesa-lens-backup-${new Date().toISOString().slice(0, 10)}${passphrase ? '-encrypted' : ''}.json`
      const file = new File([json], name, { type: 'application/json' })
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
      let done = false
      if (nav.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'M-Pesa Lens backup' })
          done = true
        } catch (e) {
          if ((e as DOMException).name === 'AbortError') return // user closed the share sheet
        }
      }
      if (!done) {
        const url = URL.createObjectURL(file)
        const a = document.createElement('a')
        a.href = url
        a.download = name
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
      }
      const now = Date.now()
      setLastBackup(now)
      await saveLastBackup(now)
      setNotes([`Backup ${passphrase ? '(encrypted) ' : ''}saved as ${name}. Keep it somewhere outside this phone's browser, like iCloud Drive.`])
    } catch (e) {
      setNotes([`Could not create the backup: ${(e as Error).message}`])
    } finally {
      setBusy(false)
    }
  }

  const onPick = async (files: FileList | null) => {
    if (!files) return
    for (const f of Array.from(files)) {
      if (f.type === 'application/json' || /\.json$/i.test(f.name)) await restoreFile(f)
      else await importFile(f)
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  const backupStale = txns.length > 0 && (lastBackup === null || Date.now() - lastBackup > BACKUP_STALE_DAYS * DAY)

  const loadDemo = async () => {
    const res = parseCsvStatement(demoCsv())
    await addTxns(res.txns, ['Loaded synthetic demo data. Nothing here is real.'])
  }

  const clearAll = async () => {
    if (!confirm('Delete all imported statements and settings from this device?')) return
    await wipe()
    setTxns([])
    setOverrides({})
    setLastBackup(null)
    setNotes([])
  }

  const setCategory = async (party: string, cat: string) => {
    const next = { ...overrides, [party]: cat }
    setOverrides(next)
    await saveOverrides(next)
  }

  const a = useMemo(() => analyze(txns, overrides), [txns, overrides])

  if (!ready) return <div className="shell" />

  return (
    <div className="shell">
      <header className="top">
        <div>
          <h1>M-Pesa Lens</h1>
          <p className="sub">
            {a ? `${fmtDate(a.from)} – ${fmtDate(a.to)} · ${txns.filter(completed).length} transactions` : 'Private. On-device. No uploads.'}
          </p>
        </div>
        {a && (
          <div className="row">
            <button className="ghost" onClick={() => setShowBackup(true)} disabled={busy}>
              Backup
            </button>
            <button className="ghost" onClick={() => fileRef.current?.click()} disabled={busy}>
              + Add
            </button>
          </div>
        )}
      </header>

      <input
        ref={fileRef}
        type="file"
        accept=".pdf,.csv,.json,application/pdf,text/csv,application/json"
        multiple
        hidden
        onChange={(e) => void onPick(e.target.files)}
      />

      {pending && (
        <PasswordDialog
          title="Statement password"
          wrong={pending.wrong}
          message="This PDF is password-protected. The password is used on this device only."
          onCancel={() => setPending(null)}
          onSubmit={(p) => void importFile(pending.file, p)}
        />
      )}
      {pendingRestore && (
        <PasswordDialog
          title="Backup passphrase"
          wrong={pendingRestore.wrong}
          message="This backup is encrypted. Enter the passphrase you chose when you made it."
          onCancel={() => setPendingRestore(null)}
          onSubmit={(p) => void restoreFile(pendingRestore.file, p)}
        />
      )}
      {showBackup && (
        <BackupSheet
          count={txns.filter(completed).length}
          lastBackup={lastBackup}
          busy={busy}
          onExport={(p) => void exportBackup(p)}
          onRestore={() => fileRef.current?.click()}
          onClose={() => setShowBackup(false)}
        />
      )}

      {backupStale && !showBackup && (
        <div className="notes warn" role="status">
          <p>{lastBackup === null ? 'You have no backup yet.' : `Your last backup was ${Math.floor((Date.now() - lastBackup) / DAY)} days ago.`} iOS can clear a web app's storage.</p>
          <button className="link" onClick={() => setShowBackup(true)}>
            Back up now
          </button>
        </div>
      )}

      {notes.length > 0 && (
        <div className="notes" role="status">
          {notes.map((n, i) => (
            <p key={i}>{n}</p>
          ))}
          <button className="link" onClick={() => setNotes([])}>
            Dismiss
          </button>
        </div>
      )}

      {!a ? (
        <Empty busy={busy} onPick={() => fileRef.current?.click()} onDemo={() => void loadDemo()} onRestore={() => fileRef.current?.click()} />
      ) : (
        <main>
          {tab === 'overview' && <Overview a={a} />}
          {tab === 'spend' && <Spend a={a} onCategory={(p, c) => void setCategory(p, c)} />}
          {tab === 'fees' && <Fees a={a} />}
          {tab === 'recurring' && <Recurring a={a} />}
          {tab === 'activity' && <Activity txns={txns} overrides={overrides} />}
          <footer className="foot">
            <p>
              Everything is computed on this device and stored in its browser storage. Figures are descriptive estimates from your
              statement, not financial advice.
            </p>
            <button className="link danger" onClick={() => void clearAll()}>
              Delete all data
            </button>
          </footer>
        </main>
      )}

      {a && (
        <nav className="tabs" aria-label="Sections">
          {TABS.map(([id, label]) => (
            <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)} aria-current={tab === id}>
              {label}
            </button>
          ))}
        </nav>
      )}
    </div>
  )
}

function Empty({
  busy,
  onPick,
  onDemo,
  onRestore,
}: {
  busy: boolean
  onPick: () => void
  onDemo: () => void
  onRestore: () => void
}) {
  return (
    <main className="empty">
      <div className="hero-icon" aria-hidden>
        ◎
      </div>
      <h2>See where your money really goes</h2>
      <p>
        Import your M-Pesa statement (PDF or CSV). It is read on this phone — no server, no account, nothing leaves the device.
      </p>
      <button className="primary" onClick={onPick} disabled={busy}>
        {busy ? 'Reading…' : 'Choose statement'}
      </button>
      <button className="ghost" onClick={onRestore} disabled={busy}>
        Restore from backup
      </button>
      <button className="ghost" onClick={onDemo} disabled={busy}>
        Try with demo data
      </button>
      <details>
        <summary>How do I get my statement?</summary>
        <p>
          In the M-PESA app or on *334#, request a full statement for the period you want. Safaricom emails a password-protected
          PDF; the password is sent by SMS. Import it here and enter the password when asked.
        </p>
      </details>
    </main>
  )
}

function PasswordDialog({
  title,
  message,
  wrong,
  onSubmit,
  onCancel,
}: {
  title: string
  message: string
  wrong: boolean
  onSubmit: (p: string) => void
  onCancel: () => void
}) {
  const [p, setP] = useState('')
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          onSubmit(p)
        }}
      >
        <h3>{title}</h3>
        <p>{wrong ? 'That did not work. Try again.' : message}</p>
        <input type="password" autoFocus value={p} onChange={(e) => setP(e.target.value)} autoComplete="off" />
        <div className="row">
          <button type="button" className="ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!p}>
            Unlock
          </button>
        </div>
      </form>
    </div>
  )
}

function BackupSheet({
  count,
  lastBackup,
  busy,
  onExport,
  onRestore,
  onClose,
}: {
  count: number
  lastBackup: number | null
  busy: boolean
  onExport: (passphrase?: string) => void
  onRestore: () => void
  onClose: () => void
}) {
  const [encrypt, setEncrypt] = useState(true)
  const [pass, setPass] = useState('')
  const [again, setAgain] = useState('')
  const tooShort = encrypt && pass.length < 8
  const mismatch = encrypt && pass !== again
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Backup and restore">
      <div className="sheet">
        <h3>Backup &amp; restore</h3>
        <p>
          {count} transactions on this device.{' '}
          {lastBackup ? `Last backup: ${fmtDate(lastBackup)}.` : 'No backup made yet.'}
        </p>
        <label className="check">
          <input type="checkbox" checked={encrypt} onChange={(e) => setEncrypt(e.target.checked)} />
          Encrypt with a passphrase (recommended)
        </label>
        {encrypt && (
          <>
            <input type="password" placeholder="Passphrase (8+ characters)" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" />
            <input type="password" placeholder="Repeat passphrase" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
            <p className="hint">If you forget the passphrase the backup cannot be recovered. It is never stored or sent anywhere.</p>
          </>
        )}
        {!encrypt && <p className="hint">An unencrypted backup contains your full transaction history, including counterparty names.</p>}
        <button className="primary" disabled={busy || count === 0 || tooShort || mismatch} onClick={() => onExport(encrypt ? pass : undefined)}>
          {busy ? 'Working…' : 'Export backup'}
        </button>
        {encrypt && pass.length > 0 && (tooShort || mismatch) && <p className="hint">{tooShort ? 'Use at least 8 characters.' : 'The passphrases do not match.'}</p>}
        <p className="hint">On iPhone this opens the share sheet. Choose "Save to Files" and pick iCloud Drive.</p>
        <button className="ghost" onClick={onRestore} disabled={busy}>
          Restore from a backup file…
        </button>
        <button className="link" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}

type A = NonNullable<ReturnType<typeof analyze>>

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <div className={`stat ${tone ?? ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

function Overview({ a }: { a: A }) {
  const f = a.forecast
  return (
    <>
      <section className="grid">
        <Stat label="Money in" value={ksh(a.income)} tone="good" />
        <Stat label="Spent" value={ksh(a.spend)} />
        <Stat label="Fees" value={ksh(a.fees)} tone="bad" />
        <Stat label="Net" value={ksh(a.net)} tone={a.net >= 0 ? 'good' : 'bad'} />
      </section>

      <section className="card">
        <h3>Insights</h3>
        <ul className="insights">
          {a.insights.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h3>By month</h3>
        <div className="legend">
          <span className="dot a" /> In <span className="dot b" /> Out
        </div>
        <Bars data={a.months.map((m) => ({ label: monthLabel(m.month), a: m.income, b: m.spend + m.fees }))} />
      </section>

      <section className="card">
        <h3>Next 30 days (estimate)</h3>
        <dl className="kv">
          {f.balanceNow !== null && (
            <>
              <dt>Last balance</dt>
              <dd>{ksh(f.balanceNow)}</dd>
            </>
          )}
          <dt>Expected income</dt>
          <dd>+ {ksh(f.expectedIncome)}</dd>
          <dt>Recurring due</dt>
          <dd>− {ksh(f.recurringDue)}</dd>
          <dt>Everyday spend</dt>
          <dd>− {ksh(f.variable)}</dd>
          {f.projected !== null && (
            <>
              <dt>Projected balance</dt>
              <dd className={f.projected < 0 ? 'neg' : ''}>{ksh(f.projected)}</dd>
            </>
          )}
        </dl>
        <p className="hint">
          Based on your last {f.basisDays} days of activity. A rough projection, not a prediction or advice.
        </p>
      </section>

      {a.anomalies.length > 0 && (
        <section className="card">
          <h3>Worth a second look</h3>
          {a.anomalies.map((x) => (
            <div className="anom" key={x.txn.id}>
              <div>
                <strong>{x.txn.party}</strong>
                <small>{fmtDate(x.txn.time)}</small>
              </div>
              <span>{ksh(x.txn.amountOut)}</span>
              <p>{x.why}</p>
            </div>
          ))}
        </section>
      )}
    </>
  )
}

function Spend({ a, onCategory }: { a: A; onCategory: (party: string, cat: string) => void }) {
  return (
    <>
      <section className="card">
        <h3>Categories</h3>
        <HBars rows={a.categories.map((c) => ({ label: c.category, value: c.total, note: `${(c.share * 100).toFixed(0)}%` }))} />
      </section>
      <section className="card">
        <h3>By weekday</h3>
        <Weekday values={a.weekday} />
      </section>
      <section className="card">
        <h3>Top counterparties</h3>
        <p className="hint">Tap a category to re-file a counterparty. Your choices are remembered on this device.</p>
        {a.parties.slice(0, 15).map((p) => (
          <div className="party" key={p.party}>
            <div>
              <strong>{p.party}</strong>
              <small>
                {p.count}× · avg {ksh(p.avg)}
              </small>
            </div>
            <div className="party-r">
              <span>{ksh(p.total)}</span>
              <select value={p.category} onChange={(e) => onCategory(p.party, e.target.value)} aria-label={`Category for ${p.party}`}>
                {CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>
        ))}
      </section>
    </>
  )
}

const FEE_LABEL: Record<string, string> = {
  send: 'Send money',
  withdraw: 'Agent withdrawals',
  paybill: 'Pay Bill',
  till: 'Till / merchant',
  fuliza: 'Fuliza',
  other: 'Other / excise',
}

function Fees({ a }: { a: A }) {
  const fu = a.fuliza
  return (
    <>
      <section className="card">
        <h3>Transaction fees</h3>
        <div className="big">{ksh(a.fees_.total)}</div>
        <p className="hint">{(a.fees_.pctOfSpend * 100).toFixed(1)}% of what you spent in this period.</p>
        <HBars rows={a.fees_.byType.map((f) => ({ label: FEE_LABEL[f.type], value: f.total, note: `${f.count}×` }))} />
        {a.fees_.smallSendFees > 0 && (
          <p className="callout">
            {ksh(a.fees_.smallSendFees)} was paid in send-money fees on transfers of KSh 100–1,000. Check whether the recipient has a
            Till or Pay Bill, which can cost less.
          </p>
        )}
      </section>

      <section className="card">
        <h3>Fuliza</h3>
        {fu.draws === 0 ? (
          <p>No Fuliza activity in this statement.</p>
        ) : (
          <>
            <dl className="kv">
              <dt>Borrowed</dt>
              <dd>{ksh(fu.drawn)}</dd>
              <dt>Draws</dt>
              <dd>{fu.draws}</dd>
              <dt>Fees paid</dt>
              <dd className="neg">{ksh(fu.fees)}</dd>
              <dt>Fees per KSh 1,000</dt>
              <dd>{ksh(fu.feePer1000)}</dd>
              <dt>Months used</dt>
              <dd>
                {fu.monthsUsed} of {fu.monthsTotal}
              </dd>
              {fu.outstanding > 1 && (
                <>
                  <dt>Drawn minus repaid</dt>
                  <dd>{ksh(fu.outstanding)}</dd>
                </>
              )}
            </dl>
            <p className="hint">Fuliza fees depend on the draw size and how long it stays outstanding.</p>
          </>
        )}
      </section>
    </>
  )
}

function Recurring({ a }: { a: A }) {
  const total = a.recurring.reduce((s, r) => s + r.perYear, 0)
  return (
    <section className="card">
      <h3>Recurring payments</h3>
      {a.recurring.length === 0 ? (
        <p>No regular payments detected yet. Import a longer statement (3+ months works best).</p>
      ) : (
        <>
          <div className="big">{ksh(total)} / year</div>
          <p className="hint">Payments to the same party, at similar amounts, on a steady rhythm.</p>
          {a.recurring.map((r) => (
            <div className="party" key={r.party}>
              <div>
                <strong>{r.party}</strong>
                <small>
                  {r.cadence} · {r.count}× · last {fmtDate(r.last)}
                </small>
                <small>Next around {fmtDate(r.next)}</small>
              </div>
              <div className="party-r">
                <span>{ksh(r.typical)}</span>
                <small>{ksh(r.perYear)}/yr</small>
              </div>
            </div>
          ))}
        </>
      )}
    </section>
  )
}

function Activity({ txns, overrides }: { txns: Txn[]; overrides: Record<string, string> }) {
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return txns.filter(completed).filter((t) => !s || t.details.toLowerCase().includes(s) || t.party.toLowerCase().includes(s)).slice(0, 200)
  }, [txns, q])
  return (
    <section className="card">
      <h3>Activity</h3>
      <input className="search" type="search" placeholder="Search merchant, person, receipt…" value={q} onChange={(e) => setQ(e.target.value)} />
      {list.map((t) => (
        <div className="tx" key={t.id}>
          <div>
            <strong>{t.party}</strong>
            <small>
              {fmtDate(t.time)} · {t.kind === 'fee' ? 'fee' : categorise(t, overrides)} · {t.receipt}
            </small>
          </div>
          <span className={t.amountIn > 0 ? 'pos' : ''}>
            {t.amountIn > 0 ? '+' : '−'} {ksh(t.amountIn || t.amountOut)}
          </span>
        </div>
      ))}
      {list.length === 200 && <p className="hint">Showing the 200 most recent matches.</p>}
    </section>
  )
}
