import { useState } from 'react'
import {
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Footprints,
  Flame,
  HeartPulse,
  Copy,
  Trash2,
  Plus,
  Check,
  ChevronRight,
  Calendar,
  Play,
  RotateCcw,
} from 'lucide-react'
import {
  blank,
  catalog,
  format,
  groups,
  local,
  lookup,
  matches,
  movement,
  muscles,
  noon,
  repeat,
  scheduled,
  shift,
  uid,
  weekday,
  weekOf,
  type Choice,
  type Routine,
  type Move,
} from '../core/model'
import { dayTotals, fmt, kilo, display } from '../core/stats'
import { Modal, Photo, Title, useGym } from './shared'
const days = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
]
const image = (group: string) =>
  '/photos/' + group.toLowerCase().replaceAll(' ', '-') + '.webp'
const cover = (r?: Routine) =>
  r?.rest ? image('rest') : r?.ex[0] ? image(r.ex[0].group) : image('planner')
export function Today() {
  const { d, go, start, user } = useGym(),
    now = local(),
    week = weekOf(now, d.prefs.sunday),
    r = scheduled(d, now),
    a = dayTotals(d, now)
  const next = Array.from({ length: 28 }, (_, i) => shift(now, i + 1)).find(
    (day) => scheduled(d, day)?.ex.length,
  )
  const planned = week.filter((day) => scheduled(d, day)?.ex.length).length,
    count = week.filter((day) => d.history.some((h) => h.date === day)).length
  const target = d.live || r
  return (
    <div className="stack">
      <Title
        title="Today"
        sub={noon(now).toLocaleDateString('en-US', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
        })}
      >
        <a className="avatar" href="#settings" aria-label="My profile">
          {user.photo ? (
            <img src={user.photo} alt="" />
          ) : (
            (user.name || user.username).slice(0, 1).toUpperCase()
          )}
        </a>
      </Title>
      <section className="hero">
        <Photo src={cover(target)} />
        <div>
          <small>
            {d.live
              ? 'Workout in progress'
              : r?.rest
                ? 'Recovery'
                : r?.ex.length
                  ? 'On the schedule'
                  : 'Your training week'}
          </small>
          <h2>
            {target?.name || (r?.rest ? 'Rest day' : 'Plan your first workout')}
          </h2>
          <p>
            {target?.ex.length
              ? muscles(target).join(' · ') +
                '  /  ' +
                target.ex.length +
                ' exercises'
              : r?.rest
                ? 'Take time to recover.'
                : 'Choose a routine or build your own.'}
          </p>
          <div className="actions">
            <button
              className="primary"
              onClick={() =>
                target?.ex.length
                  ? start(target, d.schedule[now] ? null : weekday(now))
                  : go('planner/' + weekday(now))
              }
            >
              {target?.ex.length ? <Play /> : <Calendar />}
              {d.live
                ? 'Resume workout'
                : target?.ex.length
                  ? 'Start workout'
                  : r?.rest
                    ? 'Edit plan'
                    : 'Plan workout'}
            </button>
            {!d.live && (
              <button
                onClick={() =>
                  go(target?.ex.length ? 'planner/' + weekday(now) : 'train')
                }
              >
                {target?.ex.length ? 'Edit plan' : 'Quick workout'}
              </button>
            )}
          </div>
        </div>
      </section>
      <section className="card stack">
        <div className="row">
          <h2>This week</h2>
          <a href="#planner">
            {count} days trained · {planned} planned <ChevronRight />
          </a>
        </div>
        <div className="week">
          {week.map((day) => (
            <button
              key={day}
              aria-current={day === now ? 'date' : undefined}
              onClick={() => go('planner/' + weekday(day))}
            >
              <span>{days[weekday(day)].slice(0, 3)}</span>
              <strong>
                {d.history.some((h) => h.date === day) ? (
                  <Check />
                ) : (
                  Number(day.slice(-2))
                )}
              </strong>
              {scheduled(d, day)?.ex.length ? <i /> : null}
            </button>
          ))}
        </div>
        <p>
          {next
            ? 'Next up · ' + scheduled(d, next)?.name + ' on ' + format(next)
            : 'No upcoming workouts scheduled.'}
        </p>
      </section>
      <div className="row">
        <h2>Daily activity</h2>
        <a href="#steps">
          Log steps <Plus />
        </a>
      </div>
      <div className="grid metrics">
        {(
          [
            [Footprints, 'Steps', a.steps, d.prefs.steps],
            [
              Flame,
              d.health[now]?.kcal !== undefined
                ? 'Active kcal'
                : 'Est. active kcal',
              a.total,
              d.prefs.cal,
            ],
            [HeartPulse, 'Heart rate', d.pulse?.[now], 0],
          ] as const
        ).map(([Icon, label, val, goal]) => (
          <a href="#steps" key={label} className="card">
            <Icon />
            <p>{label}</p>
            <strong>{fmt(val)}</strong>
            <p>{goal ? 'of ' + fmt(goal) : 'bpm'}</p>
            {!!goal && <progress max={goal} value={val || 0} />}
          </a>
        ))}
      </div>
      <div className="actions">
        <a className="button" href="#library">
          Exercise library
        </a>
        <a className="button" href="#history">
          History
        </a>
        {d.history[0] && !d.live && (
          <button onClick={() => start(repeat(d.history[0], true))}>
            <RotateCcw />
            Repeat last workout
          </button>
        )}
      </div>
    </div>
  )
}
export function FormGuide({
  choice,
  close,
}: {
  choice: Choice
  close: () => void
}) {
  const [view, set] = useState('Both'),
    c = lookup(choice.form || choice.name)
  return (
    <Modal title={choice.name} close={close}>
      <p>
        {choice.group}
        {choice.form ? ' · Variation of ' + choice.form : ''}
      </p>
      {c ? (
        <>
          <div className="actions">
            {['Both', 'Start', 'End'].map((v) => (
              <button key={v} aria-pressed={view === v} onClick={() => set(v)}>
                {v}
              </button>
            ))}
          </div>
          <div className="grid">
            {['Start', 'End'].map(
              (v, i) =>
                (view === 'Both' || view === v) && (
                  <figure key={v}>
                    <Photo
                      src={
                        '/photos/positions/' +
                        c.id +
                        '-' +
                        v.toLowerCase() +
                        '.webp'
                      }
                      alt={c.name + ' ' + v}
                      fallback={'/photos/exercises/' + c.id + '.webp'}
                    />
                    <figcaption>
                      {v} · {c.labels[i]}
                    </figcaption>
                  </figure>
                ),
            )}
          </div>
          <p>
            AI form photos are illustrative and may contain errors. Check your
            technique with a coach.
          </p>
          <ol>
            {c.cues.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ol>
        </>
      ) : (
        <p>No matched form photos for this custom exercise.</p>
      )}
    </Modal>
  )
}
export function Library({ choose }: { choose?: (c: Choice) => void }) {
  const { d, edit, go, start, message } = useGym(),
    [q, query] = useState(''),
    [group, filter] = useState(''),
    [detail, show] = useState<Choice>(),
    [custom, create] = useState(false)
  const choices: Choice[] = [...d.custom, ...catalog],
    results = choices.filter(
      (x) =>
        matches(x.group, group) &&
        x.name.toLowerCase().includes(q.toLowerCase()),
    )
  return (
    <div className="stack">
      {!choose && <Title title="Exercises" sub="Form library" />}
      <div className="filters">
        <input
          type="search"
          aria-label="Find exercise"
          placeholder="Search exercises"
          value={q}
          onChange={(e) => query(e.target.value)}
        />
        <select
          aria-label="Muscle"
          value={group}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">All muscles</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </div>
      <button onClick={() => create(true)}>
        <Plus />
        Custom exercise
      </button>
      {custom && (
        <Modal title="Custom exercise" close={() => create(false)}>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault()
              const values = new FormData(e.currentTarget),
                name = String(values.get('name')).trim()
              if (
                !name ||
                choices.some((x) => x.name.toLowerCase() === name.toLowerCase())
              )
                return message('Choose a unique exercise name.')
              const c = {
                id: uid(),
                name,
                group: String(values.get('group')),
                form: String(values.get('form')),
              }
              if (
                await edit((x) => {
                  x.custom.push(c)
                })
              ) {
                create(false)
                filter('')
                query(name)
                choose?.(c)
              }
            }}
          >
            <label>
              Name
              <input name="name" required maxLength={70} />
            </label>
            <label>
              Primary muscle
              <select name="group">
                {groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </label>
            <label>
              Match form photos
              <select name="form">
                <option value="">None</option>
                {catalog.map((c) => (
                  <option key={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <button className="primary">Save exercise</button>
          </form>
        </Modal>
      )}
      {!results.length && <p>No exercises match those filters.</p>}
      <div className={choose ? 'list' : 'list cards'}>
        {results.map((c) => (
          <div className="row item" key={c.id || c.name}>
            <button className="plain thumb" onClick={() => show(c)}>
              <Photo
                src={
                  lookup(c.form || c.name)
                    ? '/photos/exercises/' +
                      lookup(c.form || c.name)?.id +
                      '.webp'
                    : image(c.group)
                }
              />
              <span>
                {c.name}
                <small>{c.group}</small>
              </span>
            </button>
            <button
              className="icon"
              disabled={!choose && !!d.live}
              aria-label={'Add ' + c.name}
              onClick={() => {
                if (choose) choose(c)
                else
                  start({
                    ...blank(),
                    name: c.name,
                    ex: [movement(c, d.prefs.rest)],
                  })
              }}
            >
              <Plus />
            </button>
          </div>
        ))}
      </div>
      {detail && <FormGuide choice={detail} close={() => show(undefined)} />}
      {!choose && d.live && (
        <button onClick={() => go('train')}>
          Add moves in your active workout
        </button>
      )}
    </div>
  )
}
export function MoveActions({
  m,
  source,
  index,
  length,
  change,
  replace,
}: {
  m: Move
  source: Move[]
  index: number
  length: number
  change: (list: Move[]) => void
  replace: () => void
}) {
  const [guide, open] = useState(false),
    { d } = useGym()
  function reorder(to: number) {
    changeList((list) => list.splice(to, 0, list.splice(index, 1)[0]))
  }
  function changeList(fn: (list: Move[]) => void) {
    const list = structuredClone(source)
    fn(list)
    change(list)
  }

  return (
    <div className="actions compact">
      <button onClick={() => open(true)}>Form</button>
      <button onClick={replace}>Replace</button>
      <button
        aria-label="Move up"
        disabled={!index}
        onClick={() => reorder(index - 1)}
      >
        <ArrowUp />
      </button>
      <button
        aria-label="Move down"
        disabled={index === length - 1}
        onClick={() => reorder(index + 1)}
      >
        <ArrowDown />
      </button>
      <button
        aria-label="Duplicate"
        onClick={() =>
          changeList((list) =>
            list.splice(index + 1, 0, {
              ...structuredClone(m),
              id: uid(),
              sets: m.sets.map((s) => ({ ...s, done: false })),
            }),
          )
        }
      >
        <Copy />
      </button>
      <button
        aria-label="Remove exercise"
        onClick={() => {
          if (confirm('Remove ' + m.name + '?'))
            changeList((list) => list.splice(index, 1))
        }}
      >
        <Trash2 />
      </button>
      {guide && (
        <FormGuide
          choice={d.custom.find((c) => c.name === m.name) || m}
          close={() => open(false)}
        />
      )}
    </div>
  )
}
export function Planner({ quick = false }: { quick?: boolean }) {
  const { d, edit, part, go, start, message } = useGym()
  const index = /^[0-6]$/.test(part) ? Number(part) : -1
  const [picking, pick] = useState(-2),
    [removed, undo] = useState<Move[]>(),
    [date, select] = useState(local()),
    [once, mode] = useState(false)
  const [single, setSingle] = useState<Routine>({
    ...blank(),
    name: 'Quick workout',
  })
  const [name, title] = useState(d.template)
  const draft = d.draft,
    r = quick || once ? single : draft[index]
  function change(next: Routine) {
    const value = { ...next, groups: muscles(next) }
    if (quick || once) setSingle(value)
    else
      void edit((x) => {
        x.draft[index] = value
      })
  }
  function list(ex: Move[]) {
    if (ex.length < r.ex.length) undo(r.ex)
    change({ ...r, ex, rest: false })
  }
  function saveWeek() {
    if (!draft.every((x) => x.rest || !x.ex.length || x.name.trim()))
      return message('Name each workout.')
    void edit((x) => {
      x.plan = structuredClone(x.draft)
      x.saved = local()
      x.template = name
    }).then((ok) => {
      if (ok) {
        message('Week saved')
        go('today')
      }
    })
  }
  if (r)
    return (
      <div className="stack">
        <Title
          title={
            quick ? 'Quick workout' : once ? 'One-off workout' : days[index]
          }
          sub="Workout planner"
        />
        {once && (
          <label>
            Date
            <input
              type="date"
              value={date}
              min={local()}
              onChange={(e) => select(e.target.value)}
            />
          </label>
        )}
        <label>
          Workout name
          <input
            maxLength={70}
            value={r.name}
            placeholder="e.g. Upper body"
            onChange={(e) =>
              change({ ...r, name: e.target.value, rest: false })
            }
          />
        </label>
        <p>
          {r.rest
            ? 'Rest day'
            : muscles(r).join(' · ') ||
              'Choose exercises to see your target muscles.'}
        </p>
        {r.ex.map((m, i) => (
          <section className="card stack" key={m.id}>
            <h3>
              {i + 1}. {m.name}
            </h3>
            <div className="filters">
              <label>
                Sets
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={m.sets.length}
                  onChange={(e) => {
                    const n = Math.min(20, Math.max(1, +e.target.value))
                    list(
                      r.ex.map((v, j) =>
                        i === j
                          ? {
                              ...v,
                              sets: Array.from(
                                { length: n },
                                (_, k) => v.sets[k] || { ...v.sets.at(-1)! },
                              ),
                            }
                          : v,
                      ),
                    )
                  }}
                />
              </label>
              <label>
                Rest (sec)
                <input
                  type="number"
                  min="0"
                  max="3600"
                  value={m.rest || ''}
                  onChange={(e) =>
                    list(
                      r.ex.map((v, j) =>
                        i === j
                          ? {
                              ...v,
                              rest: Math.max(
                                0,
                                Math.min(+e.target.value, 3600),
                              ),
                            }
                          : v,
                      ),
                    )
                  }
                />
              </label>
            </div>
            <details>
              <summary>Set targets · {d.prefs.unit} and reps</summary>
              {m.sets.map((s, j) => (
                <div key={j} className="filters">
                  <label>
                    Weight {j + 1}
                    <input
                      type="number"
                      min="0"
                      step=".01"
                      defaultValue={+display(s.weight, d.prefs.unit).toFixed(2)}
                      onChange={(e) => {
                        const ex = structuredClone(r.ex)
                        ex[i].sets[j].weight = kilo(
                          Math.max(0, +e.target.value),
                          d.prefs.unit,
                        )
                        list(ex)
                      }}
                    />
                  </label>
                  <label>
                    Reps {j + 1}
                    <input
                      type="number"
                      min="1"
                      defaultValue={s.reps}
                      onChange={(e) => {
                        const ex = structuredClone(r.ex)
                        ex[i].sets[j].reps = Math.max(
                          1,
                          Math.floor(+e.target.value),
                        )
                        list(ex)
                      }}
                    />
                  </label>
                </div>
              ))}
            </details>
            <MoveActions
              m={m}
              source={r.ex}
              index={i}
              length={r.ex.length}
              change={list}
              replace={() => pick(i)}
            />
          </section>
        ))}
        <div className="actions">
          <button onClick={() => pick(-1)}>
            <Plus />
            Add exercise
          </button>
          {removed && (
            <button
              onClick={() => {
                list(removed)
                undo(undefined)
              }}
            >
              Restore
            </button>
          )}
          {!quick && (
            <button
              onClick={() => {
                if (!r.ex.length || confirm('Replace the exercises with rest?'))
                  change(blank(true))
              }}
            >
              Rest day
            </button>
          )}
        </div>
        {picking !== -2 && (
          <Modal
            title={picking < 0 ? 'Add exercise' : 'Replace exercise'}
            close={() => pick(-2)}
          >
            <Library
              choose={(c) => {
                const ex = [...r.ex]
                ex[picking < 0 ? ex.length : picking] = movement(
                  c,
                  d.prefs.rest,
                )
                list(ex)
                pick(-2)
              }}
            />
          </Modal>
        )}
        <div className="actions dock">
          <button
            onClick={() => {
              if (!confirm('Discard these day edits?')) return
              if (!quick && !once)
                void edit((x) => {
                  x.draft[index] = structuredClone(x.plan?.[index] || blank())
                })
              mode(false)
              go(quick ? 'today' : 'planner')
            }}
          >
            Cancel
          </button>
          <button
            className="primary"
            disabled={
              !((r.ex.length && r.name.trim()) || r.rest) ||
              (once && (!date || date < local()))
            }
            onClick={async () => {
              if (quick) return start(r)
              if (once) {
                if (d.schedule[date] && !confirm('Replace this date?')) return
                if (
                  await edit((x) => {
                    x.schedule[date] = r
                  })
                )
                  mode(false)
              } else go('planner')
            }}
          >
            {quick
              ? 'Start workout'
              : once
                ? 'Schedule workout'
                : 'Keep in draft'}
            <ArrowRight />
          </button>
        </div>
      </div>
    )
  return (
    <div className="stack">
      <Title title="Weekly plan" sub="Workout planner" />
      <label>
        Routine name
        <input
          value={name}
          onChange={(e) => {
            title(e.target.value)
            void edit((x) => {
              x.template = e.target.value
            })
          }}
          maxLength={55}
        />
      </label>
      <div className="list">
        {weekOf(local(), d.prefs.sunday).map((day) => {
          const i = weekday(day),
            r = draft[i]
          return (
            <button
              key={day}
              className="item row"
              onClick={() => {
                undo(undefined)
                go('planner/' + i)
              }}
            >
              <span className="thumb">
                <Photo src={cover(r)} />
                <span>
                  <small>{days[i]}</small>
                  {r.rest ? 'Rest day' : r.name || 'Add workout'}
                  <p>{muscles(r).join(' · ')}</p>
                </span>
              </span>
              <ChevronRight />
            </button>
          )
        })}
      </div>
      <div className="actions">
        <button
          onClick={() =>
            edit((x) => {
              x.draft = x.draft.map((r) => (r.ex.length ? r : blank(true)))
            })
          }
        >
          Fill empty days with rest
        </button>
        <button
          onClick={() => {
            setSingle(blank())
            undo(undefined)
            mode(true)
          }}
        >
          One-off workout
        </button>
        <button
          onClick={() => {
            if (confirm('Revert to your saved week?'))
              void edit((x) => {
                x.draft = structuredClone(x.plan || x.draft.map(() => blank()))
              })
          }}
        >
          Revert draft
        </button>
      </div>
      <h2>Workout library</h2>
      <div className="actions">
        <button
          disabled={!name.trim()}
          onClick={() => {
            if (
              d.library.some((l) => l.name === name) &&
              !confirm('Replace saved routine?')
            )
              return
            void edit((x) => {
              x.library = x.library.filter((l) => l.name !== name)
              x.library.push({ name, week: structuredClone(draft) })
            })
          }}
        >
          Save as template
        </button>
        {d.library.map((l, i) => (
          <div key={i} className="actions">
            <button
              onClick={() => {
                if (confirm('Load this template over your draft?')) {
                  void edit((x) => {
                    x.draft = structuredClone(l.week)
                    x.template = l.name
                  })
                  title(l.name)
                }
              }}
            >
              {l.name}
            </button>
            <button
              aria-label="Delete template"
              onClick={() => {
                if (confirm('Delete this template?'))
                  void edit((x) => {
                    x.library.splice(i, 1)
                  })
              }}
            >
              <Trash2 />
            </button>
          </div>
        ))}
      </div>
      {Object.entries(d.schedule).map(([date, r]) => (
        <div key={date} className="row">
          <span>
            {date} · {r.name || 'Rest day'}
          </span>
          <button
            onClick={() => {
              if (confirm('Remove this date override?'))
                void edit((x) => {
                  delete x.schedule[date]
                })
            }}
          >
            Remove
          </button>
        </div>
      ))}
      <button className="primary dock" onClick={saveWeek}>
        Save week
        <Check />
      </button>
    </div>
  )
}
