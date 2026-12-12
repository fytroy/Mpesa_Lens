import { MONTHS } from '../lib/types'

export const ksh = (n: number) => 'KSh ' + Math.round(n).toLocaleString('en-KE')
export const kshShort = (n: number) =>
  Math.abs(n) >= 1_000_000 ? (n / 1_000_000).toFixed(1) + 'M' : Math.abs(n) >= 1000 ? (n / 1000).toFixed(n >= 10_000 ? 0 : 1) + 'k' : String(Math.round(n))
export const monthLabel = (m: string) => MONTHS[parseInt(m.slice(5), 10) - 1] + " '" + m.slice(2, 4)

export function Bars({
  data,
}: {
  data: { label: string; a: number; b: number }[]
}) {
  const max = Math.max(1, ...data.flatMap((d) => [d.a, d.b]))
  return (
    <svg viewBox="0 0 320 150" className="chart" role="img" aria-label="Income and spend by month">
      {data.map((d, i) => {
        const x = i * (320 / data.length) + 6
        const bw = (320 / data.length - 12) / 2
        const ha = (d.a / max) * 105
        const hb = (d.b / max) * 105
        return (
          <g key={d.label}>
            <rect x={x} y={120 - ha} width={bw} height={ha} rx="3" className="bar-a" />
            <rect x={x + bw + 2} y={120 - hb} width={bw} height={hb} rx="3" className="bar-b" />
            <text x={x + bw} y="138" textAnchor="middle" className="axis">
              {d.label}
            </text>
            <title>{`${d.label}: in ${ksh(d.a)}, out ${ksh(d.b)}`}</title>
          </g>
        )
      })}
    </svg>
  )
}

export function HBars({ rows }: { rows: { label: string; value: number; note?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <div className="hbars">
      {rows.map((r) => (
        <div className="hbar" key={r.label}>
          <div className="hbar-top">
            <span className="hbar-label">{r.label}</span>
            <span className="hbar-val">
              {ksh(r.value)}
              {r.note && <em> · {r.note}</em>}
            </span>
          </div>
          <div className="track">
            <div className="fill" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export function Weekday({ values }: { values: number[] }) {
  const names = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
  const max = Math.max(1, ...values)
  return (
    <div className="weekday" role="img" aria-label="Spend by weekday">
      {values.map((v, i) => (
        <div key={i} className="wd">
          <div className="wd-bar" style={{ height: `${Math.max(4, (v / max) * 64)}px` }} title={ksh(v)} />
          <span>{names[i]}</span>
        </div>
      ))}
    </div>
  )
}
