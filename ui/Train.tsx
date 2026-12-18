import { useEffect, useState } from 'react'
import {
  Check,
  ChevronDown,
  Minus,
  Pause,
  Play,
  Plus,
  Trash2,
  Timer,
  ArrowLeft,
} from 'lucide-react'
import {
  clock,
  elapsed,
  groups,
  identifier,
  kinds,
  local,
  lookup,
  matches,
  movement,
  repeat,
  restLeft,
  togglePause,
  type Lift,
  type Live,
  type Move,
  type Past,
} from '../core/model'
import { display, finish, fmt, kilo, stats } from '../core/stats'
import { Library, MoveActions, Planner } from './Plan'
import { Modal, Title, useGym } from './shared'
function Counter({
  label,
  n,
  set,
  step = 1,
}: {
  label: string
  n: number
  set: (n: number) => void
  step?: number
}) {
  const [draft, type] = useState<string>()
  function change(x: number) {
    set(Math.max(0, Math.min(10000, x)))
  }
  return (
    <span className="counter">
      <button aria-label={'Decrease ' + label} onClick={() => change(n - step)}>
        <Minus />
      </button>
      <input
        aria-label={label}
        inputMode="decimal"
        value={draft ?? Number(n.toFixed(2))}
        onFocus={(e) => {
          type(e.target.value)
          e.target.select()
        }}
        onBlur={() => type(undefined)}
        onChange={(e) => {
          const v = e.target.value.replace(',', '.')
          if ((step === 1 ? /^\d{0,5}$/ : /^\d{0,5}(\.\d{0,2})?$/).test(v)) {
            type(v)
            change(+v || 0)
          }
        }}
      />
      <button aria-label={'Increase ' + label} onClick={() => change(n + step)}>
        <Plus />
      </button>
    </span>
  )
}
function Exercises({
  work,
  update,
}: {
  work: Live
  update: (fn: (v: Live) => void) => void
}) {
  const { d } = useGym(),
    unit = d.prefs.unit
  const [picker, pick] = useState(-2),
    [removed, undo] = useState<Move[]>(),
    [fold, collapse] = useState<string[]>([])
  const change = (list: Move[]) => {
    if (list.length < work.ex.length) undo(work.ex)
    update((v) => (v.ex = list))
  }
  const active = d.live?.id === work.id
  return (
    <>
      {work.ex.map((m, i) => {
        const previous = d.history
          .filter((h) => h.id !== work.id && h.date <= work.date)
          .flatMap((h) => h.ex)
          .find(
            (e) =>
              !e.skip &&
              identifier(e) === identifier(m) &&
              e.sets.some((s) => s.done),
          )
          ?.sets.filter((s) => s.done)
        function edit(fn: (e: Move) => void) {
          update((v) => fn(v.ex[i]))
        }
        return (
          <section className="card stack" key={m.id}>
            <button
              className="plain row"
              aria-expanded={!fold.includes(m.id)}
              onClick={() =>
                collapse(
                  fold.includes(m.id)
                    ? fold.filter((k) => k !== m.id)
                    : [...fold, m.id],
                )
              }
            >
              <h2>{m.name}</h2>
              <span>
                {m.skip
                  ? 'Skipped'
                  : m.sets.filter((s) => s.done).length + ' / ' + m.sets.length}
                <ChevronDown />
              </span>
            </button>
            {!fold.includes(m.id) && (
              <>
                {!m.skip && (
                  <>
                    <MoveActions
                      source={work.ex}
                      m={m}
                      index={i}
                      length={work.ex.length}
                      change={change}
                      replace={() => pick(i)}
                    />
                    <p>
                      Previous ·{' '}
                      {previous
                        ?.map(
                          (s) =>
                            fmt(display(s.weight, unit)) +
                            ' ' +
                            unit +
                            ' × ' +
                            s.reps,
                        )
                        .join(' / ') || 'First time'}
                    </p>
                    <div className="setline labels">
                      <span>Set</span>
                      <span>{unit}</span>
                      <span>Reps</span>
                      <span>Done</span>
                    </div>
                    {m.sets.map((s, j) => {
                      function patch(change: Partial<Lift>) {
                        edit((e) => Object.assign(e.sets[j], change))
                      }
                      const last =
                        previous?.[j] || m.sets[j - 1] || previous?.at(-1)
                      return (
                        <div
                          className={'set ' + (s.done ? 'done' : '')}
                          key={j}
                        >
                          <div className="setline">
                            <b>{j + 1}</b>
                            <Counter
                              label={'Weight ' + (j + 1)}
                              n={display(s.weight, unit)}
                              step={2.5}
                              set={(n) => patch({ weight: kilo(n, unit) })}
                            />
                            <Counter
                              label={'Reps ' + (j + 1)}
                              n={s.reps}
                              set={(n) =>
                                patch({
                                  reps: n,
                                  ...(!n ? { done: false } : {}),
                                })
                              }
                            />
                            <button
                              className="icon"
                              aria-label={'Done ' + (j + 1)}
                              aria-pressed={s.done}
                              disabled={!s.reps}
                              onClick={() =>
                                update((v) => {
                                  v.ex[i].sets[j].done = !s.done
                                  if (active && !s.done)
                                    v.until =
                                      (v.paused || Date.now()) + m.rest * 1000
                                })
                              }
                            >
                              <Check />
                            </button>
                          </div>
                          <details>
                            <summary>
                              {s.kind}
                              {s.failure ? ' · Failure' : ''}
                              {s.rir !== null ? ' · ' + s.rir + ' RIR' : ''} ·
                              Edit set
                            </summary>
                            <div className="actions">
                              <select
                                aria-label="Set type"
                                value={s.kind}
                                onChange={(e) =>
                                  patch({
                                    kind: e.target.value as Lift['kind'],
                                  })
                                }
                              >
                                {kinds.map((k) => (
                                  <option key={k}>{k}</option>
                                ))}
                              </select>
                              <label>
                                RIR
                                <input
                                  type="number"
                                  min="0"
                                  max="30"
                                  placeholder="Reps in reserve"
                                  value={s.rir ?? ''}
                                  onChange={(e) =>
                                    patch({
                                      rir: e.target.value
                                        ? Math.min(
                                            30,
                                            Math.max(0, +e.target.value),
                                          )
                                        : null,
                                    })
                                  }
                                />
                              </label>
                              <label>
                                <input
                                  type="checkbox"
                                  checked={s.failure}
                                  onChange={(e) =>
                                    patch({ failure: e.target.checked })
                                  }
                                />
                                Failure
                              </label>
                              {last && (
                                <button
                                  onClick={() => patch({ weight: last.weight })}
                                >
                                  Copy weight
                                </button>
                              )}
                              <button
                                disabled={m.sets.length < 2}
                                onClick={() => {
                                  if (
                                    !s.done ||
                                    confirm('Delete completed set?')
                                  )
                                    edit((e) => e.sets.splice(j, 1))
                                }}
                              >
                                <Trash2 />
                                Remove set
                              </button>
                            </div>
                          </details>
                        </div>
                      )
                    })}
                    <button
                      onClick={() =>
                        edit((e) =>
                          e.sets.push({ ...e.sets.at(-1)!, done: false }),
                        )
                      }
                    >
                      <Plus />
                      Add set
                    </button>
                    <label>
                      Notes
                      <input
                        value={m.notes}
                        placeholder="Grip, tempo, how it felt…"
                        onChange={(e) =>
                          edit((a) => (a.notes = e.target.value))
                        }
                        maxLength={500}
                      />
                    </label>
                  </>
                )}
                <div className="row">
                  <button onClick={() => edit((e) => (e.skip = !e.skip))}>
                    {m.skip ? 'Restore exercise' : 'Skip exercise'}
                  </button>
                  {active && (
                    <button
                      onClick={() =>
                        update(
                          (v) =>
                            (v.until =
                              (v.paused || Date.now()) + m.rest * 1000),
                        )
                      }
                    >
                      <Timer />
                      {m.rest}s rest
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        )
      })}
      <div className="actions">
        <button onClick={() => pick(-1)}>
          <Plus />
          Add exercise
        </button>
        {removed && (
          <button
            onClick={() => {
              change(removed)
              undo(undefined)
            }}
          >
            Restore removed
          </button>
        )}
      </div>
      {picker !== -2 && (
        <Modal title="Select exercise" close={() => pick(-2)}>
          <Library
            choose={(c) => {
              const ex = [...work.ex]
              ex[picker < 0 ? ex.length : picker] = movement(c, d.prefs.rest)
              change(ex)
              pick(-2)
            }}
          />
        </Modal>
      )}
    </>
  )
}
export function Train() {
  const { d, edit, go, message } = useGym(),
    l = d.live
  const [now, tick] = useState(Date.now),
    [review, show] = useState(false),
    [busy, wait] = useState(false),
    [notes, type] = useState(''),
    [rating, rate] = useState(3),
    [targets, apply] = useState(false)
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 500)
    return () => clearInterval(timer)
  }, [])
  if (!l) return <Planner quick />
  const update = (fn: (v: Live) => void) => {
    void edit((x) => {
      if (x.live) fn(x.live)
    })
  }
  const result = stats(l),
    left = restLeft(l, now)
  return (
    <div className="stack">
      <Title title={l.name} sub="Live workout" />
      <div className="row sticky">
        <strong>{clock(elapsed(l, now))}</strong>
        <button onClick={() => update((v) => togglePause(v, Date.now()))}>
          {l.paused ? <Play /> : <Pause />}
          {l.paused ? 'Resume' : 'Pause'}
        </button>
        <button
          className="primary"
          disabled={!result.sets}
          onClick={() => show(true)}
        >
          Finish
        </button>
      </div>
      <Exercises work={l} update={update} />
      {left > 0 && (
        <div className="row dock">
          <b>Rest {clock(left)}</b>
          <button onClick={() => update((v) => (v.until += 30000))}>
            +30s
          </button>
          <button onClick={() => update((v) => (v.until = 0))}>
            Skip rest
          </button>
        </div>
      )}
      {!result.sets && <p>Complete at least one set to finish.</p>}
      <button
        className="danger"
        onClick={async () => {
          if (
            confirm('Discard this workout?') &&
            (await edit((x) => {
              x.live = null
            }, true))
          )
            go('today')
        }}
      >
        Discard workout
      </button>
      {review && (
        <Modal title="Review workout" close={() => show(false)}>
          <Summary item={l} />
          <label>
            Session notes
            <textarea
              maxLength={1500}
              value={notes}
              onChange={(e) => type(e.target.value)}
            />
          </label>
          <label>
            Effort · {rating}/5
            <input
              type="range"
              min={1}
              max={5}
              value={rating}
              onChange={(e) => rate(+e.target.value)}
            />
          </label>
          {l.day !== null && (
            <label>
              <input
                type="checkbox"
                checked={targets}
                onChange={(e) => apply(e.target.checked)}
              />
              Update matching plan targets
            </label>
          )}
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              wait(true)
              const ok = await edit(
                (x) => finish(x, l, notes, rating, targets),
                true,
              )
              if (ok) {
                go('history/' + l.id)
                message('Workout saved')
              } else {
                wait(false)
                show(false)
              }
            }}
          >
            Save workout
          </button>
        </Modal>
      )}
    </div>
  )
}
function Summary({ item }: { item: Live }) {
  const { d } = useGym(),
    s = stats(item)
  return (
    <div className="card">
      <h3>
        {s.sets} sets · {s.reps} reps
      </h3>
      <p>
        {fmt(display(s.volume, d.prefs.unit))} {d.prefs.unit} volume
      </p>
    </div>
  )
}
export function HistoryPage() {
  const { d, edit, go, part, start } = useGym(),
    [query, search] = useState(''),
    [muscle, filter] = useState(''),
    [date, select] = useState(''),
    [draft, update] = useState<Past>()
  const h = d.history.find((r) => r.id === part)
  if (h && draft && draft.id === h.id)
    return (
      <div className="stack">
        <Title title="Edit workout" />
        <label>
          Workout date
          <input
            type="date"
            max={local()}
            value={draft.date}
            onChange={(e) => update({ ...draft, date: e.target.value })}
          />
        </label>
        <label>
          Notes
          <input
            value={draft.notes}
            onChange={(e) => update({ ...draft, notes: e.target.value })}
          />
        </label>
        <Exercises
          work={draft}
          update={(fn) => {
            const v = structuredClone(draft)
            fn(v)
            update(v)
          }}
        />
        <div className="actions">
          <button onClick={() => update(undefined)}>Cancel</button>
          <button
            className="primary"
            disabled={!stats(draft).sets || !draft.date || draft.date > local()}
            onClick={async () => {
              if (
                await edit((x) => {
                  x.history = x.history
                    .map((v) => (v.id === draft.id ? draft : v))
                    .sort((a, b) => b.date.localeCompare(a.date))
                })
              )
                update(undefined)
            }}
          >
            Save changes
          </button>
        </div>
      </div>
    )
  if (h)
    return (
      <div className="stack">
        <a href="#history">
          <ArrowLeft />
          History
        </a>
        <Title title={h.name} sub={h.date} />
        <Summary item={h} />
        <p>
          {clock(h.seconds)} · {h.kcal} kcal estimated · Effort {h.rating}/5
        </p>
        <p>{h.notes}</p>
        {h.ex
          .filter((m) => !m.skip)
          .map((m) => (
            <div className="card stack" key={m.id}>
              <a href={'#progress/' + encodeURIComponent(identifier(m))}>
                {m.name}
              </a>
              {m.sets
                .filter((s) => s.done)
                .map((s, i) => (
                  <p key={i}>
                    {s.kind} · {fmt(display(s.weight, d.prefs.unit))}{' '}
                    {d.prefs.unit} × {s.reps}
                    {s.failure ? ' · Failure' : ''}
                    {s.rir !== null ? ' · RIR ' + s.rir : ''}
                  </p>
                ))}
              <p>{m.notes}</p>
            </div>
          ))}
        <div className="actions">
          <button className="primary" onClick={() => start(repeat(h, true))}>
            {d.live ? 'Resume active workout' : 'Repeat workout'}
          </button>
          <a href="#progress">View progress</a>
          <button onClick={() => update(structuredClone(h))}>Edit</button>
          <button
            className="danger"
            onClick={async () => {
              if (
                confirm('Permanently delete this workout?') &&
                (await edit((x) => {
                  x.history = x.history.filter((r) => r.id !== h.id)
                }, true))
              )
                go('history')
            }}
          >
            Delete
          </button>
        </div>
      </div>
    )
  const shown = d.history.filter(
    (r) =>
      (!date || date === r.date) &&
      (!muscle || r.ex.some((m) => !m.skip && matches(m.group, muscle))) &&
      [r.name, ...r.ex.map((m) => m.name)].some((n) =>
        n.toLowerCase().includes(query.toLowerCase()),
      ),
  )
  return (
    <div className="stack">
      <Title title="History" sub="Training log" />
      <div className="filters">
        <input
          type="search"
          placeholder="Find a workout or exercise"
          aria-label="Search history"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="Filter muscle"
          value={muscle}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">All muscles</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <input
          aria-label="Filter date"
          type="date"
          value={date}
          max={local()}
          onChange={(e) => select(e.target.value)}
        />
      </div>
      {!shown.length && (
        <p>No workouts here yet. Completed workouts appear here.</p>
      )}
      {shown.map((h) => (
        <button
          className="item row"
          key={h.id}
          onClick={() => go('history/' + h.id)}
        >
          <span className="thumb">
            {lookup(h.ex[0]?.name || '') && (
              <img
                src={'/photos/exercises/' + lookup(h.ex[0].name)?.id + '.webp'}
                alt=""
              />
            )}
            <span>
              {h.name}
              <small>{h.date}</small>
            </span>
          </span>
          <span>{stats(h).sets} sets</span>
        </button>
      ))}
    </div>
  )
}
