import test from 'node:test'
import assert from 'node:assert/strict'
import {
  begin,
  blank,
  catalog,
  elapsed,
  initial,
  makeSet,
  movement,
  restLeft,
  shift,
  togglePause,
  upgrade,
  weekOf,
  type Past,
} from '../core/model'
import {
  csv,
  dayTotals,
  display,
  finish,
  kilo,
  records,
  stats,
} from '../core/stats'
import { backup, restore } from '../device/vault'
import { calendar } from '../device/reminders'
function bench(...pairs: number[][]) {
  const m = movement(catalog[0], 90)
  m.sets = pairs.map(([weight, reps]) => ({
    ...makeSet(),
    weight,
    reps,
    done: true,
  }))
  return {
    ...begin({ ...blank(), name: 'Bench', ex: [m] }, null),
    ex: [m],
    seconds: 60,
    notes: '',
    rating: 3,
    kcal: 20,
  } satisfies Past
}
test('bench acceptance, incomplete, 1, 8, 15 reps and skipped exercises', () => {
  const h = bench([60, 10], [65, 8], [70, 6])
  assert.deepEqual(stats(h), {
    sets: 3,
    reps: 24,
    weight: 70,
    volume: 1540,
    estimate: 84,
    maxReps: 10,
  })
  h.ex[0].sets[2].done = false
  assert.equal(stats(h).volume, 1120)
  h.ex[0].skip = true
  assert.equal(stats(h).sets, 0)
  assert.equal(stats(bench([75, 8])).volume, 600)
  assert.equal(stats(bench([75, 8])).estimate, 95)
  assert.equal(stats(bench([100, 1])).estimate, 100)
  const v = stats(bench([30, 15]))
  assert.equal(v.volume, 450)
  assert.equal(v.estimate, undefined)
  assert.equal(kilo(display(75, 'lb'), 'lb'), 75)
})
test('weekly running records, baseline and ties, legacy names', () => {
  const sessions = [40, 45, 42, 50, 60, 60].map((v, i) => ({
    ...bench([v, 6]),
    date: shift('2026-02-02', 7 * i),
  }))
  delete sessions[0].ex[0].exerciseId
  const r = records(sessions, catalog[0].id).filter(
    (v) => v.metric === 'weight',
  )
  assert.deepEqual(
    r.map((v) => v.high),
    [40, 45, 45, 50, 60, 60],
  )
  assert.deepEqual(
    r.map((v) => v.status),
    ['baseline', 'record', 'below', 'record', 'record', 'tie'],
  )
})
test('local civil days and week start across DST', () => {
  assert.equal(shift('2026-03-08', 1), '2026-03-09')
  assert.equal(weekOf('2026-11-01', true)[0], '2026-11-01')
  assert.equal(weekOf('2026-11-01', false)[0], '2026-10-26')
})
test('pause and resume use timestamps, exactly one finish', () => {
  const l = bench([100, 2])
  l.start = 1000
  l.until = 95000
  togglePause(l, 5000)
  assert.equal(elapsed(l, 50000), 4)
  assert.equal(restLeft(l, 50000), 90)
  togglePause(l, 60000)
  assert.equal(elapsed(l, 65000), 9)
  assert.equal(restLeft(l, 65000), 85)
  const d = initial()
  d.live = l
  finish(d, l, '', 4, false, 65000)
  assert.throws(() => finish(d, l, '', 4, false))
  assert.equal(d.history.length, 1)
})
test('manual steps, overlap, energy and CSV rules', () => {
  const d = initial(),
    date = '2025-01-01'
  assert.equal(dayTotals(d, date).steps, undefined)
  d.activity[date] = { steps: 10000, other: 100, overlap: 1000, label: '' }
  assert.equal(dayTotals(d, date).total, 322)
  d.health[date] = { steps: 0, kcal: 0 }
  assert.equal(dayTotals(d, date).total, 0)
  assert.equal(csv('date,steps\n2025-01-01,99', d)[0].replace, true)
  for (const bad of [
    '2025-02-31,1',
    '2025-01-02,-1',
    '2099-01-02,3',
    '2025-01-01,1\n2025-01-01,1',
  ])
    assert.throws(() => csv('date,steps\n' + bad, d))
})
test('v1 upgrade, protected backup excludes sync, rejects corruption and account mismatch', async () => {
  const d = initial()
  d.history = [bench([75, 8])]
  d.health = { '2026-01-01': { steps: 100 } }
  assert.equal(upgrade({ ...d, version: 1 }).version, 2)
  assert.throws(() => upgrade({ ...d, draft: [] }))
  const pass = crypto.randomUUID(),
    a = await backup(d, 'mine', pass),
    b = await backup(d, 'mine', pass)
  assert.notEqual(a, b)
  assert.ok(!a.includes('Bench'))
  const r = await restore(a, 'mine', pass)
  assert.deepEqual(r.data.health, {})
  assert.deepEqual(r.data.history, d.history)
  await assert.rejects(restore(a, 'other', pass))
  await assert.rejects(restore(a, 'mine', pass + 'x'))
  await assert.rejects(restore(a.slice(0, -4), 'mine', pass))
  d.plan = d.draft
  d.draft[0] = d.history[0]
  d.prefs.reminder = '08:12'
  assert.match(calendar(d), /T081200/)
  assert.match(calendar(d), /RRULE:FREQ=WEEKLY/)
})
