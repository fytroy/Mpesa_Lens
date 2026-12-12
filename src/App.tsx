import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bars, HBars, Weekday, ksh, monthLabel } from './components/charts'
import { CATEGORIES, analyze, categorise, completed } from './lib/analyze'
import { demoCsv } from './lib/demo'
import { parseCsvStatement } from './lib/parse'
import { PasswordNeeded, parseFile } from './lib/pdf'
import { loadOverrides, loadTxns, mergeTxns, saveOverrides, saveTxns, wipe } from './lib/store'
import type { Txn } from './lib/types'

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
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void (async () => {
      setTxns(await loadTxns())
      setOverrides(await loadOverrides())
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

  const onPick = async (files: FileList | null) => {
    if (!files) return
    for (const f of Array.from(files)) await importFile(f)
    if (fileRef.current) fileRef.current.value = ''
  }

  const loadDemo = async () => {
    const res = parseCsvStatement(demoCsv())
    await addTxns(res.txns, ['Loaded synthetic demo data. Nothing here is real.'])
  }

  const clearAll = async () => {
    if (!confirm('Delete all imported statements and settings from this device?')) return
    await wipe()
    setTxns([])
    setOverrides({})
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
          <button className="ghost" onClick={() => fileRef.current?.click()} disabled={busy}>
            + Add
          </button>
        )}
      </header>

      <input
        ref={fileRef}
        type="file"
        accept=".pdf,.csv,application/pdf,text/csv"
        multiple
        hidden
        onChange={(e) => void onPick(e.target.files)}
      />

      {pending && <PasswordDialog wrong={pending.wrong} onCancel={() => setPending(null)} onSubmit={(p) => void importFile(pending.file, p)} />}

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
        <Empty busy={busy} onPick={() => fileRef.current?.click()} onDemo={() => void loadDemo()} />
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

function Empty({ busy, onPick, onDemo }: { busy: boolean; onPick: () => void; onDemo: () => void }) {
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

function PasswordDialog({ wrong, onSubmit, onCancel }: { wrong: boolean; onSubmit: (p: string) => void; onCancel: () => void }) {
  const [p, setP] = useState('')
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="PDF password">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          onSubmit(p)
        }}
      >
        <h3>Statement password</h3>
        <p>{wrong ? 'That password did not work. Try again.' : 'This PDF is password-protected. The password is used on this device only.'}</p>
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
