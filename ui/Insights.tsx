import { useState } from 'react'
import { Footprints, Flame, HeartPulse, Trophy } from 'lucide-react'
import {
  format,
  identifier,
  local,
  shift,
  weekOf,
  type Data,
} from '../core/model'
import {
  best,
  csv,
  dayTotals,
  display,
  fmt,
  kilo,
  metrics,
  records,
  stats,
  streak,
  sum,
} from '../core/stats'
import { Title, Modal, useGym, formData, errorText } from './shared'
const ranges = { '7D': 7, '30D': 30, '3M': 91, '6M': 183, '1Y': 365, All: 0 }
const labels = {
  weight: 'Top weight',
  volume: 'Volume',
  maxReps: 'Best set reps',
  estimate: 'Est. 1RM',
}
function Chart({
  points,
  label,
}: {
  points: { date: string; value: number }[]
  label: string
}) {
  if (!points.length) return <p>No eligible sets in this range.</p>
  const values = points.map((p) => p.value),
    max = best(values)!,
    low = Math.min(...values),
    range = max - low || 1
  const xy = values.map((v, i) => [
    values.length === 1 ? 180 : 16 + (i * 328) / (values.length - 1),
    max === low ? 70 : 125 - ((v - low) / range) * 100,
  ])
  return (
    <figure className="chart">
      <figcaption>
        {label} · Peak {fmt(max)}
      </figcaption>
      <svg
        viewBox="0 0 360 150"
        role="img"
        aria-label={points.map((p) => p.date + ' ' + fmt(p.value)).join(', ')}
      >
        {[25, 75, 125].map((y) => (
          <path
            key={y}
            d={'M0 ' + y + 'h360'}
            stroke="#38383b"
            strokeDasharray="2,4"
          />
        ))}
        <polyline
          points={xy.map((p) => p.join(',')).join(' ')}
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        {xy.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={4} fill="currentColor">
            <title>{points[i].date + ' · ' + fmt(values[i])}</title>
          </circle>
        ))}
      </svg>
      <div className="row">
        <p>{format(points[0].date)}</p>
        <p>{format(points.at(-1)!.date)}</p>
      </div>
    </figure>
  )
}
export function Insights() {
  const { d, part } = useGym(),
    [range, pick] = useState<keyof typeof ranges>('30D'),
    [metric, select] = useState<keyof typeof labels>('estimate')
  const all = [...d.history]
      .reverse()
      .sort((a, b) => a.date.localeCompare(b.date)),
    unit = d.prefs.unit
  const choices = new Map(
    all.flatMap((h) =>
      h.ex
        .filter((m) => !m.skip && m.sets.some((s) => s.done))
        .map((m) => [identifier(m), m.name] as const),
    ),
  )
  const [selected, choose] = useState('')
  const id =
    selected ||
    [...choices.keys()].find((k) => encodeURIComponent(k) === part) ||
    [...choices.keys()][0]
  const history = all.filter(
    (h) => !ranges[range] || h.date >= shift(local(), 1 - ranges[range]),
  )
  const data = history
    .map((h) => ({ h, ...stats(h, id) }))
    .filter((v) => v.sets)
  const convert = (v: number, m: string) =>
    m === 'maxReps' ? v : display(v, unit)
  const points = data.flatMap((v) =>
    v[metric] === undefined
      ? []
      : [{ date: v.h.date, value: convert(v[metric], metric) }],
  )
  const muscles: Record<string, number> = {}
  for (const h of history)
    for (const m of h.ex)
      if (!m.skip)
        muscles[m.group] =
          (muscles[m.group] || 0) + m.sets.filter((s) => s.done).length
  const prs = records(d.history, id)
  const week = weekOf(local(), d.prefs.sunday)
  return (
    <div className="stack">
      <Title title="Progress" sub="Training insights" />
      <div className="actions compact">
        {(Object.keys(ranges) as (keyof typeof ranges)[]).map((r) => (
          <button key={r} aria-pressed={range === r} onClick={() => pick(r)}>
            {r}
          </button>
        ))}
      </div>
      <div className="grid metrics">
        <div className="card">
          <p>Workouts</p>
          <strong>{history.length}</strong>
        </div>
        <div className="card">
          <p>Volume · {unit}</p>
          <strong>
            {fmt(display(sum(history.map((h) => stats(h).volume)), unit))}
          </strong>
        </div>
        <div className="card">
          <p>Day streak</p>
          <strong>{streak(d)}</strong>
        </div>
      </div>
      <p>
        This week ·{' '}
        {week.filter((day) => d.history.some((h) => h.date === day)).length} of
        7 days trained
      </p>
      {!id ? (
        <div className="card">
          <p>Finish a workout to see your strength progression.</p>
          <a href="#train">Start training</a>
        </div>
      ) : (
        <>
          <section className="card stack">
            <h2>Strength progression</h2>
            <div className="filters">
              <select
                aria-label="Exercise"
                value={id}
                onChange={(e) => choose(e.target.value)}
              >
                {Array.from(choices, ([k, n]) => (
                  <option value={k} key={k}>
                    {n}
                  </option>
                ))}
              </select>
              <select
                aria-label="Metric"
                value={metric}
                onChange={(e) => select(e.target.value as keyof typeof labels)}
              >
                {Object.entries(labels).map(([key, v]) => (
                  <option key={key} value={key}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <Chart
              points={points}
              label={
                labels[metric] + (metric === 'maxReps' ? '' : ' · ' + unit)
              }
            />
            {metric === 'estimate' && (
              <p>
                Estimated from sets of 1–12 reps. Your actual max may differ.
              </p>
            )}
          </section>
          <h2>
            <Trophy /> All-time bests
          </h2>
          <div className="grid metrics">
            {metrics.map((m) => {
              const rows = prs.filter((p) => p.metric === m),
                r = rows
                  .filter((p) => ['baseline', 'record'].includes(p.status))
                  .at(-1)
              return (
                <div key={m} className="card">
                  <p>{labels[m]}</p>
                  {r && (
                    <>
                      <strong>
                        {fmt(convert(r.high, m))}
                        {m !== 'maxReps' ? ' ' + unit : ''}
                      </strong>
                      <p>
                        {r.status === 'baseline'
                          ? 'Baseline'
                          : 'Personal record'}{' '}
                        · {format(r.date)}
                      </p>
                    </>
                  )}
                </div>
              )
            })}
          </div>
          <h2>Exercise history</h2>
          {data
            .slice()
            .reverse()
            .map((v) => (
              <a key={v.h.id} className="row item" href={'#history/' + v.h.id}>
                {format(v.h.date)} · {v.sets} sets, {v.reps} reps
                <span>
                  {fmt(display(v.volume, unit))} {unit}
                </span>
              </a>
            ))}
          <h2>Sets by muscle</h2>
          {Object.entries(muscles)
            .filter(([, n]) => n > 0)
            .map(([m, n]) => (
              <div className="row" key={m}>
                <span>
                  {m} · {n}
                </span>
                <progress
                  aria-label={m}
                  value={n}
                  max={sum(Object.values(muscles))}
                />
              </div>
            ))}
        </>
      )}
    </div>
  )
}
export function Daily() {
  const { d, edit, message } = useGym(),
    [date, select] = useState(local()),
    [rows, preview] = useState<ReturnType<typeof csv>>([]),
    [err, warn] = useState('')
  const a = dayTotals(d, date),
    e = d.activity[date],
    p = d.prefs,
    week = weekOf(date, p.sunday),
    sync = d.health[date]
  async function save(event: React.FormEvent<HTMLFormElement>) {
    const f = formData(event)
    if (+f.overlap > +f.steps) return warn('Overlap cannot exceed steps.')
    const ok = await edit((x) => {
      if (f.steps || f.other)
        x.activity[date] = {
          steps: +f.steps,
          other: +f.other,
          label: f.label,
          overlap: +f.overlap,
        }
      else delete x.activity[date]
      x.pulse ??= {}
      if (f.pulse) x.pulse[date] = +f.pulse
      else delete x.pulse[date]
      if (f.weight) x.weights[date] = kilo(+f.weight, p.unit)
      else delete x.weights[date]
      const last = Object.keys(x.weights).sort().at(-1)
      if (last) x.prefs.weight = x.weights[last]
      else if (d.weights[date]) x.prefs.weight = 0
    })
    if (ok) {
      warn('')
      message('Activity saved')
    }
  }
  return (
    <div className="stack">
      <Title title="Activity" sub="Daily readings" />
      <label>
        Day
        <input
          type="date"
          max={local()}
          value={date}
          onChange={(e) => {
            if (e.target.value && e.target.value <= local())
              select(e.target.value)
          }}
        />
      </label>
      <div className="grid metrics">
        <div className="card">
          <Footprints />
          <p>Steps</p>
          <strong>{fmt(a.steps)}</strong>
          <p>
            Est. {fmt(a.distance)} {p.distance}
          </p>
        </div>
        <div className="card">
          <Flame />
          <p>{sync?.kcal !== undefined ? 'Synced' : 'Est.'} active kcal</p>
          <strong>{fmt(a.total)}</strong>
        </div>
        <div className="card">
          <HeartPulse />
          <p>Pulse · bpm</p>
          <strong>{fmt(d.pulse?.[date])}</strong>
        </div>
      </div>
      <p>
        Est. walking {fmt(a.walk)} kcal · Lifting {fmt(a.lift)} kcal · Other{' '}
        {fmt(e?.other)} kcal
      </p>
      {sync && <p>Synced readings override manual totals where available.</p>}
      <form
        key={date + JSON.stringify(e)}
        className="card stack"
        onSubmit={save}
      >
        <h2>Log readings</h2>
        <div className="fields">
          <label>
            Steps
            <input
              type="number"
              name="steps"
              min="0"
              max="200000"
              defaultValue={e?.steps}
            />
          </label>
          <label>
            Steps in workouts
            <input
              type="number"
              name="overlap"
              min="0"
              max="200000"
              defaultValue={e?.overlap}
            />
          </label>
          <label>
            Other active kcal
            <input
              type="number"
              name="other"
              min="0"
              max="30000"
              defaultValue={e?.other}
            />
          </label>
          <label>
            Activity name
            <input name="label" maxLength={70} defaultValue={e?.label} />
          </label>
          <label>
            Heart rate (bpm)
            <input
              type="number"
              name="pulse"
              min="1"
              max="300"
              defaultValue={d.pulse?.[date]}
            />
          </label>
          <label>
            Body weight ({p.unit})
            <input
              name="weight"
              type="number"
              step="0.01"
              min="1"
              max={p.unit === 'kg' ? 600 : 1300}
              defaultValue={
                d.weights[date]
                  ? +display(d.weights[date], p.unit).toFixed(2)
                  : ''
              }
            />
          </label>
        </div>
        <p>
          Clear a reading and save to remove it. Enter only calories outside
          workouts and walking.
        </p>
        <button className="primary">Save readings</button>
      </form>
      {err && <p role="alert">{err}</p>}
      <h2>Weekly goals</h2>
      {(['steps', 'total'] as const).map((k) => {
        const value = sum(week.map((day) => dayTotals(d, day)[k] || 0)),
          goal = 7 * (k === 'steps' ? p.steps : p.cal)
        return (
          <label key={k}>
            {fmt(value)} / {fmt(goal)} {k === 'steps' ? 'steps' : 'kcal'}
            <progress max={goal} value={value} />
          </label>
        )
      })}
      <div className="list">
        {week.map((day) => (
          <button
            className="item row"
            disabled={day > local()}
            key={day}
            onClick={() => select(day)}
          >
            {format(day)}
            <span>{fmt(dayTotals(d, day).steps)} steps</span>
          </button>
        ))}
      </div>
      <label>
        Import daily steps · CSV (date,steps)
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            try {
              if (file.size > 500000) throw Error('File too large.')
              preview(csv(await file.text(), d))
              warn('')
            } catch (e) {
              warn(errorText(e))
            }
          }}
        />
      </label>
      {rows.length > 0 && (
        <Modal title="Review daily totals" close={() => preview([])}>
          <p>
            {rows.length} dates · {rows.filter((r) => r.replace).length}{' '}
            replacements
          </p>
          <div className="scroll">
            {rows.map((r) => (
              <p key={r.date}>
                {r.date} · {r.steps} {r.replace ? ' · Replace' : ''}
                {r.synced ? ' · Health takes priority' : ''}
              </p>
            ))}
          </div>
          <button
            className="primary"
            onClick={async () => {
              if (
                await edit((x: Data) => {
                  for (const row of rows)
                    x.activity[row.date] = {
                      ...(x.activity[row.date] || { other: 0, label: '' }),
                      steps: row.steps,
                      overlap: 0,
                    }
                })
              )
                preview([])
            }}
          >
            Import totals
          </button>
        </Modal>
      )}
    </div>
  )
}
