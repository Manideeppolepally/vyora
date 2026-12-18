import { z } from 'zod'
import catalog from './catalog.json'
export { catalog }
const number = z.number().nonnegative(),
  str = z.string(),
  flag = z.boolean(),
  date = z.iso.date()
export const kinds = ['Working', 'Warm-up', 'Drop'] as const
const series = z.object({
  weight: number,
  reps: number.int(),
  kind: z.enum(kinds),
  done: flag,
  failure: flag,
  rir: number.nullable(),
})
const move = z.object({
  id: str,
  exerciseId: str.optional(),
  name: str,
  group: str,
  sets: z.array(series).min(1),
  rest: number,
  notes: str,
  skip: flag,
})
const routine = z.object({
  name: str,
  rest: flag,
  groups: z.array(str),
  minutes: number,
  ex: z.array(move),
})
const live = routine.extend({
  id: str,
  day: number.int().max(6).nullable(),
  date,
  start: number,
  elapsed: number,
  paused: number,
  until: number,
})
const past = live.extend({
  seconds: number,
  notes: str,
  rating: number,
  kcal: number,
})
const week = z.array(routine).length(7)
const prefs = z.object({
  name: str,
  unit: z.enum(['kg', 'lb']),
  distance: z.enum(['km', 'mi']),
  age: number.max(130),
  height: number.max(300),
  weight: number.max(800),
  steps: number.positive(),
  cal: number.positive(),
  rest: number.max(3600),
  sunday: flag,
  reminder: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$|^$/),
})
const activity = z.object({
  steps: number.int().max(200000),
  other: number.max(30000),
  label: str,
  overlap: number.optional(),
})
const fields = {
  prefs,
  plan: week.nullable(),
  draft: week,
  template: str,
  saved: str,
  library: z.array(z.object({ name: str, week })),
  custom: z.array(
    z.object({
      name: str,
      group: str,
      form: str.optional(),
      id: str.optional(),
    }),
  ),
  live: live.nullable(),
  history: z.array(past),
  activity: z.record(date, activity),
  pulse: z.record(date, number.int().min(1).max(300)).optional(),
  read: str,
}
const extras = {
  weights: z.record(date, number.max(800)),
  schedule: z.record(date, routine),
  health: z.record(
    date,
    z.object({ steps: number.optional(), kcal: number.optional() }),
  ),
  updated: number,
  notify: flag,
}
export const schema = z
  .object({ ...fields, ...extras, version: z.literal(2) })
  .refine(
    (d) =>
      new Set(d.history.map((h) => h.id)).size === d.history.length &&
      !d.history.some((h) => h.id === d.live?.id),
    'Duplicate session',
  )
export type Data = z.infer<typeof schema>
export type Move = z.infer<typeof move>
export type Routine = z.infer<typeof routine>
export type Live = z.infer<typeof live>
export type Past = z.infer<typeof past>
export type Lift = z.infer<typeof series>
export type Choice = { name: string; group: string; form?: string; id?: string }
export type User = {
  id: string
  role: 'owner' | 'member'
  username: string
  name: string
  photo: string
  google: boolean
  vault: string
}
export function upgrade(raw: unknown): Data {
  if ((raw as { version?: number })?.version === 1) {
    const v1 = z.object({ ...fields, version: z.literal(1) }).parse(raw)
    return schema.parse({
      ...v1,
      version: 2,
      health: {},
      weights: {},
      updated: 0,
      notify: false,
      schedule: {},
    })
  }
  return schema.parse(raw)
}
export const blank = (rest = false): Routine => ({
  rest,
  name: '',
  groups: [],
  minutes: 0,
  ex: [],
})
export const emptyWeek = () => Array.from({ length: 7 }, () => blank())
export function initial(): Data {
  return {
    version: 2,
    prefs: {
      name: '',
      age: 0,
      height: 0,
      weight: 0,
      unit: 'kg',
      distance: 'km',
      steps: 10000,
      cal: 500,
      rest: 90,
      sunday: false,
      reminder: '',
    },
    draft: emptyWeek(),
    plan: null,
    template: 'My week',
    saved: '',
    history: [],
    live: null,
    custom: [],
    activity: {},
    library: [],
    read: '',
    schedule: {},
    weights: {},
    health: {},
    updated: 0,
    notify: false,
  }
}
export const groups = [
  'Chest',
  'Back',
  'Shoulders',
  'Arms',
  'Legs',
  'Core',
  'Cardio',
  'Glutes',
  'Triceps',
  'Biceps',
  'Mobility',
  'Full body',
]
export const matches = (g: string, filter: string) =>
  !filter ||
  filter === g ||
  (filter === 'Arms' && ['Triceps', 'Biceps'].includes(g))
export const uid = () => crypto.randomUUID()
export const lookup = (name: string) =>
  catalog.find((c) => c.name.toLowerCase() === name.toLowerCase())
export function identifier(m: Choice & { exerciseId?: string }) {
  return m.exerciseId || lookup(m.name)?.id || m.name.trim().toLowerCase()
}
export const makeSet = (): Lift => ({
  weight: 0,
  reps: 10,
  kind: 'Working',
  failure: false,
  rir: null,
  done: false,
})
export function movement(choice: Choice, rest: number): Move {
  return {
    id: uid(),
    exerciseId: choice.id || identifier(choice),
    name: choice.name,
    group: choice.group,
    rest,
    skip: false,
    notes: '',
    sets: Array.from({ length: 3 }, makeSet),
  }
}
export const muscles = (r: Routine) => [
  ...new Set(r.ex.filter((e) => !e.skip).map((e) => e.group)),
]
export function repeat(r: Routine, completed = false): Routine {
  const ex = r.ex
    .filter((e) => !e.skip)
    .map((m) => ({
      ...m,
      id: uid(),
      sets: m.sets
        .filter((s) => !completed || s.done)
        .map((s) => ({ ...s, done: false })),
    }))
    .filter((e) => e.sets.length)
  return {
    ...blank(),
    name: r.name,
    minutes: r.minutes,
    ex,
    groups: muscles({ ...r, ex }),
  }
}
export function local(d = new Date()) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export const noon = (day: string) => new Date(day + 'T12:00:00')
export const shift = (day: string, n: number) => {
  const d = noon(day)
  d.setDate(d.getDate() + n)
  return local(d)
}
export const weekday = (day: string) => (noon(day).getDay() + 6) % 7
export const weekOf = (day: string, sunday: boolean) =>
  Array.from({ length: 7 }, (_, i) =>
    shift(day, i - ((weekday(day) + Number(sunday)) % 7)),
  )
export const format = (day: string) =>
  noon(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
export const scheduled = (d: Data, day: string) =>
  d.schedule[day] || d.plan?.[weekday(day)]
export function begin(r: Routine, day: number | null, now = Date.now()): Live {
  const copy = repeat(r)
  if (day !== null) copy.ex.forEach((m, i) => (m.id = r.ex[i].id))
  return {
    ...copy,
    day,
    id: uid(),
    date: local(new Date(now)),
    start: now,
    elapsed: 0,
    until: 0,
    paused: 0,
  }
}
export const elapsed = (l: Live, now: number) =>
  Math.floor((l.elapsed + (l.paused ? 0 : Math.max(0, now - l.start))) / 1000)
export const restLeft = (l: Live, now: number) =>
  Math.max(0, Math.ceil((l.until - (l.paused || now)) / 1000))
export function togglePause(l: Live, now: number) {
  if (l.paused) {
    if (l.until) l.until += Math.max(0, now - l.paused)
    l.paused = 0
    l.start = now
  } else {
    l.elapsed += Math.max(0, now - l.start)
    l.paused = now
  }
}
export const clock = (secs: number) =>
  [
    ...(secs >= 3600 ? [Math.floor(secs / 3600)] : []),
    Math.floor(secs / 60) % 60,
    secs % 60,
  ]
    .map((n) => String(Math.floor(n)).padStart(2, '0'))
    .join(':')
