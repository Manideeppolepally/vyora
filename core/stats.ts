import {
  identifier,
  local,
  shift,
  type Data,
  type Lift,
  type Routine,
  type Past,
  type Live,
  elapsed,
} from './model'
export const display = (kg: number, u: string) =>
  u === 'lb' ? kg / 0.45359237 : kg
export const kilo = (n: number, u: string) => (u === 'lb' ? n * 0.45359237 : n)
export const fmt = (n: number | undefined) =>
  n === undefined
    ? '—'
    : n.toLocaleString('en-US', { maximumFractionDigits: 2 })
export const sum = (a: number[]) => a.reduce((s, v) => s + v, 0)
export const best = (a: number[]) => (a.length ? Math.max(...a) : undefined)
export const estimate = (s: Lift) =>
  s.reps === 1
    ? s.weight
    : s.reps >= 2 && s.reps <= 12 && s.weight > 0
      ? s.weight * (1 + s.reps / 30)
      : undefined
export function stats(r: Routine, id?: string) {
  const sets = r.ex
    .filter((m) => !m.skip && (!id || identifier(m) === id))
    .flatMap((m) => m.sets.filter((s) => s.done))
  return {
    sets: sets.length,
    reps: sum(sets.map((s) => s.reps)),
    maxReps: best(sets.map((s) => s.reps)),
    weight: best(sets.map((s) => s.weight)),
    volume: sum(sets.map((s) => s.weight * s.reps)),
    estimate: best(
      sets.map(estimate).filter((v): v is number => v !== undefined),
    ),
  }
}
export const metrics = ['weight', 'maxReps', 'volume'] as const
export function records(history: Past[], id: string) {
  const maxima: Partial<Record<(typeof metrics)[number], number>> = {}
  return [...history]
    .reverse()
    .sort((a, b) => a.date.localeCompare(b.date))
    .flatMap((r) => {
      const v = stats(r, id)
      return !v.sets
        ? []
        : metrics.flatMap((metric) => {
            const value = v[metric]!,
              last = maxima[metric]
            const status =
              last === undefined
                ? 'baseline'
                : Math.abs(value - last) < 1e-6
                  ? 'tie'
                  : value > last
                    ? 'record'
                    : 'below'
            const high = Math.max(last ?? value, value)
            maxima[metric] = high
            return [{ metric, status, value, high, date: r.date, id: r.id }]
          })
    })
}
export function dayTotals(d: Data, date: string) {
  const a = d.activity[date],
    h = d.health[date],
    steps = h?.steps ?? a?.steps
  const km =
    steps === undefined
      ? undefined
      : (steps * (d.prefs.height || 170) * 0.00414) / 1000
  const walk =
    km === undefined
      ? undefined
      : Math.round(
          0.5 *
            (d.prefs.weight || 70) *
            km *
            (1 -
              Math.min(
                1,
                (h?.steps !== undefined ? 0 : a?.overlap || 0) / (steps || 1),
              )),
        )
  const workouts = d.history.filter((w) => w.date === date)
  const lift = sum(workouts.map((w) => w.kcal))
  return {
    steps,
    distance:
      km === undefined
        ? undefined
        : km * (d.prefs.distance === 'mi' ? 0.621371 : 1),
    walk,
    lift,
    total:
      h?.kcal ??
      (a || walk !== undefined || workouts.length
        ? (walk || 0) + lift + (a?.other || 0)
        : undefined),
    workouts,
  }
}
export function streak(d: Data, today = local()) {
  const dates = new Set(
    d.history.filter((w) => stats(w).sets).map((w) => w.date),
  )
  let n = 0,
    date = dates.has(today) ? today : shift(today, -1)
  while (dates.has(date)) {
    n++
    date = shift(date, -1)
  }
  return n
}
export function finish(
  d: Data,
  l: Live,
  notes: string,
  rating: number,
  targets: boolean,
  now = Date.now(),
) {
  if (
    l.id !== d.live?.id ||
    !stats(l).sets ||
    d.history.some((h) => h.id === l.id)
  )
    throw Error('No active completed sets')
  const seconds = elapsed(l, now)
  d.history.unshift({
    ...l,
    seconds,
    notes,
    rating,
    kcal: Math.round((((8.75 * (d.prefs.weight || 70)) / 200) * seconds) / 60),
  })
  if (targets && l.day !== null && d.plan) {
    const plan = d.plan[l.day],
      clean = JSON.stringify(plan) === JSON.stringify(d.draft[l.day])
    for (const m of plan.ex) {
      const sets = l.ex
        .find(
          (e) => e.id === m.id && !e.skip && identifier(e) === identifier(m),
        )
        ?.sets.filter((s) => s.done)
      if (sets?.length) m.sets = sets.map((s) => ({ ...s, done: false }))
    }
    if (clean) d.draft[l.day] = structuredClone(plan)
  }
  d.live = null
}
export function csv(text: string, d: Data, today = local()) {
  const rows = text.trim().split(/\r?\n/)
  if (
    !/^date,steps$/i.test(rows.shift() || '') ||
    !rows.length ||
    rows.length > 10000
  )
    throw Error('Use date,steps and one daily total per line.')
  const seen = new Set<string>()
  return rows.map((row, i) => {
    const [date, n, ...rest] = row.trim().split(',')
    if (
      rest.length ||
      !/^\d{4}-\d\d-\d\d$/.test(date) ||
      date > today ||
      local(new Date(date + 'T12:00:00')) !== date ||
      !/^\d{1,6}$/.test(n || '') ||
      +n > 200000
    )
      throw Error('Invalid date or steps in row ' + (i + 2))
    if (seen.has(date)) throw Error('Duplicate date ' + date)
    seen.add(date)
    return {
      date,
      steps: +n,
      replace: !!d.activity[date],
      synced: d.health[date]?.steps !== undefined,
    }
  })
}
