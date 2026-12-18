import { useState, useEffect } from 'react'
import {
  ChevronRight,
  LogOut,
  Users,
  Download,
  ShieldCheck,
} from 'lucide-react'
import {
  Title,
  useGym,
  formData,
  Modal,
  Password,
  Username,
  errorText,
} from './shared'
import { native, post, saveFile, type Reply, type Member } from '../device/api'
import { backup, restore } from '../device/vault'
import { readings, type Status } from '../device/health'
import { calendar } from '../device/reminders'
import { initial, local } from '../core/model'
import { display, kilo } from '../core/stats'
async function jpeg(file: File) {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 5000000
  )
    throw Error('Choose JPEG, PNG or WebP up to 5 MB.')
  const img = await createImageBitmap(file),
    size = Math.min(img.width, img.height)
  const c = document.createElement('canvas')
  c.width = c.height = 320
  c.getContext('2d')!.drawImage(
    img,
    (img.width - size) / 2,
    (img.height - size) / 2,
    size,
    size,
    0,
    0,
    320,
    320,
  )
  img.close()
  return c.toDataURL('image/jpeg', 0.82)
}
function Backups() {
  const { d, user, edit, message } = useGym()
  const [file, set] = useState<File>(),
    [secret, type] = useState(''),
    [error, warn] = useState(''),
    [importing, preview] = useState<Awaited<ReturnType<typeof restore>>>(),
    [busy, wait] = useState(false)
  async function run(read: boolean) {
    warn('')
    wait(true)
    try {
      if (read && file) {
        if (file.size > 25000000) throw Error('Backup too large.')
        preview(await restore(await file.text(), user.id, secret))
      } else {
        saveFile('vyora-' + local() + '.json', await backup(d, user.id, secret))
        type('')
      }
    } catch (e) {
      warn(
        e instanceof Error && e.name === 'Error'
          ? e.message
          : 'Invalid backup or recovery secret. Nothing changed.',
      )
    } finally {
      wait(false)
    }
  }
  return (
    <section className="stack card">
      <h2>
        <ShieldCheck /> Backups
      </h2>
      <p>
        Workouts stay on this device. Signing in elsewhere won’t restore them.
        Keep your recovery secret separately. We can’t recover it. Synced health
        readings are excluded.
      </p>
      <label>
        Recovery secret
        <input
          type="password"
          autoComplete="off"
          placeholder="12+ characters for protected backups"
          value={secret}
          onChange={(e) => type(e.target.value)}
        />
      </label>
      <button disabled={busy} onClick={() => run(false)}>
        <Download />
        Export backup
      </button>
      <label>
        Choose a Vyora backup
        <input
          type="file"
          accept=".json"
          onChange={(e) => set(e.target.files?.[0])}
        />
      </label>
      <button disabled={!file || busy} onClick={() => run(true)}>
        Import backup
      </button>
      {error && <p role="alert">{error}</p>}
      {importing && (
        <Modal title="Restore backup?" close={() => preview(undefined)}>
          <p>
            {importing.data.history.length} workouts ·{' '}
            {importing.data.library.length} templates ·{' '}
            {importing.data.live ? 'Active workout' : 'No active workout'}
          </p>
          {importing.legacy && (
            <p>
              Legacy files have no verified owner. Import only your own file.
            </p>
          )}
          <p>
            This replaces the current plan, settings, history and any open
            workout. Export a safety copy first.
          </p>
          <button
            onClick={async () => {
              if (
                await edit((x) => {
                  Object.assign(x, importing.data, {
                    pulse: importing.data.pulse || {},
                    health: x.health,
                    updated: x.updated,
                  })
                }, true)
              ) {
                preview(undefined)
                type('')
                message('Backup restored')
              } else preview(undefined)
            }}
          >
            Confirm restore
          </button>
        </Modal>
      )}
      <button
        className="danger"
        onClick={async () => {
          if (
            confirm(
              'Clear all local workouts, settings and health readings for this account? Export a backup first. Your membership stays active.',
            )
          ) {
            if (native) await readings(user.id, 'disconnect')
            if (
              await edit((x) => {
                Object.assign(x, initial(), { pulse: {} })
              }, true)
            )
              location.reload()
          }
        }}
      >
        Clear local data
      </button>
    </section>
  )
}
export function Health({ hidden = false }: { hidden?: boolean }) {
  const { d, user, edit } = useGym(),
    [status, set] = useState<Status>(),
    [err, warn] = useState('')
  async function run(method: Parameters<typeof readings>[1]) {
    try {
      warn('')
      let result = await readings(user.id, method)
      if (result.enabled && ['connect', 'status'].includes(method))
        result = await readings(user.id, 'sync')
      set(result)
      if (result.error || result.denied)
        return warn('Check permissions, unlock the device and retry.')
      if (method === 'disconnect' || result.enabled)
        await edit((x) => {
          x.health =
            method === 'disconnect' ? {} : { ...x.health, ...result.days }
          x.updated = result.updatedAt
        })
    } catch (e) {
      warn(errorText(e))
    }
  }
  useEffect(() => {
    if (!native) return
    const refresh = () => {
      if (!document.hidden) void run('status')
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [])
  if (hidden) return null
  return (
    <section className="card stack">
      <h2>Health sync</h2>
      {native ? (
        <>
          {status?.needsInstall && (
            <p>Install or update Health Connect on Google Play.</p>
          )}
          <p>
            {status?.available
              ? 'Use Health Connect or Apple Health to manage permissions.'
              : 'Checking health service availability.'}{' '}
            {d.updated
              ? 'Last sync ' + new Date(d.updated).toLocaleString()
              : ''}
          </p>
          <div className="actions">
            {!status?.enabled ? (
              <button onClick={() => run('connect')}>Connect health</button>
            ) : (
              <>
                <button onClick={() => run('sync')}>Sync now</button>
                {status.backgroundSupported && !status.background && (
                  <button onClick={() => run('enableBackground')}>
                    Allow background access
                  </button>
                )}
                <button
                  onClick={() => {
                    if (confirm('Disconnect and clear synced readings?'))
                      void run('disconnect')
                  }}
                >
                  Disconnect
                </button>
              </>
            )}
          </div>
        </>
      ) : (
        <p>
          Health Connect and Apple Health require the mobile app. Use manual
          readings or import a steps CSV in Activity.
        </p>
      )}
      {err && <p role="alert">{err}</p>}
      <a href="#steps">
        Activity <ChevronRight />
      </a>
    </section>
  )
}
export function Settings() {
  const { user, logout, update, d, edit, message } = useGym(),
    [photo, set] = useState(user.photo),
    [err, warn] = useState(''),
    p = d.prefs
  async function change(action: string, data: Record<string, unknown>) {
    try {
      warn('')
      await post(action, { ...data, account: user.id })
      message('Saved')
      return true
    } catch (e) {
      warn(errorText(e))
      return false
    }
  }
  return (
    <div className="stack">
      <Title title="Profile" sub={user.role + ' · ' + user.username} />
      <div className="actions">
        <button onClick={logout}>
          <LogOut />
          Log out
        </button>
        {user.role === 'owner' && (
          <a href="#members" className="button primary">
            <Users />
            Manage members
          </a>
        )}
        <a href="#history">History</a>
        <a href="#library">Exercises</a>
      </div>
      {err && <p role="alert">{err}</p>}
      <form
        className="card stack"
        onSubmit={async (e) => {
          const name = formData(e).name.trim()
          if (await change('profile', { name, photo }))
            update({ ...user, name, photo })
        }}
      >
        <h2>Edit profile</h2>
        {photo && (
          <div className="actions">
            <img className="avatar" alt="Profile" src={photo} />
            <button type="button" onClick={() => set('')}>
              Remove photo
            </button>
          </div>
        )}
        <label>
          Display name
          <input name="name" defaultValue={user.name} maxLength={35} />
        </label>
        <label>
          Photo · up to 5 MB
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={async (e) => {
              try {
                if (e.target.files?.[0]) set(await jpeg(e.target.files[0]))
              } catch (e) {
                warn(errorText(e))
              }
            }}
          />
        </label>
        <button>Save profile</button>
      </form>
      {!user.google && (
        <details className="card">
          <summary>Change password</summary>
          <form
            className="stack"
            onSubmit={async (e) => {
              const form = e.currentTarget
              if (await change('password', formData(e))) form.reset()
            }}
          >
            <Password name="current" label="Current password" current />
            <Password label="New password" />
            <button>Change password</button>
          </form>
        </details>
      )}
      <form
        className="stack card"
        key={p.unit + String(p.sunday)}
        onSubmit={async (e) => {
          const f = formData(e)
          if (
            await edit((x) => {
              x.prefs = {
                ...p,
                unit: f.unit === 'lb' ? 'lb' : 'kg',
                distance: f.distance === 'mi' ? 'mi' : 'km',
                steps: +f.steps,
                cal: +f.cal,
                age: +f.age,
                weight:
                  +f.weight === +display(p.weight, p.unit).toFixed(2)
                    ? p.weight
                    : kilo(+f.weight, p.unit),
                height: +f.height,
                reminder: f.reminder,
                sunday: f.start === 'Sunday',
                rest: +f.rest,
              }
            })
          )
            message('Settings saved')
        }}
      >
        <h2>Settings</h2>
        <div className="fields">
          {(
            [
              ['unit', 'Weight unit', ['kg', 'lb'], p.unit],
              ['distance', 'Distance', ['km', 'mi'], p.distance],
              [
                'start',
                'Week starts',
                ['Monday', 'Sunday'],
                p.sunday ? 'Sunday' : 'Monday',
              ],
            ] as const
          ).map(([k, label, choices, v]) => (
            <label key={k}>
              {label}
              <select name={k} defaultValue={v}>
                {choices.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          ))}
          {(
            [
              ['steps', 'Step goal', 1, 200000],
              ['cal', 'Active kcal goal', 1, 30000],
              ['rest', 'Rest seconds', 0, 3600],
              ['age', 'Age', 0, 130],
              ['height', 'Height (cm)', 0, 300],
              [
                'weight',
                'Weight (' + p.unit + ')',
                0,
                p.unit === 'kg' ? 600 : 1300,
              ],
            ] as const
          ).map(([k, label, min, max]) => (
            <label key={k}>
              {label}
              <input
                name={k}
                type="number"
                step={k === 'weight' ? 0.01 : 1}
                min={min}
                max={max}
                required={['steps', 'cal', 'rest'].includes(k)}
                defaultValue={
                  k === 'weight'
                    ? +display(p.weight, p.unit).toFixed(2) || ''
                    : p[k] || (k === 'rest' ? 0 : '')
                }
              />
            </label>
          ))}
          <label>
            Reminder time
            <input type="time" name="reminder" defaultValue={p.reminder} />
          </label>
        </div>
        <p>
          Calorie and distance estimates use 70 kg and 170 cm when left blank.
        </p>
        <button className="primary">Save settings</button>
      </form>
      <section className="card stack">
        <h2>Workout reminders</h2>
        <p>
          Save a time first. Browser alerts need the app open. Import the
          calendar file to get reminders while it’s closed.
        </p>
        <button
          disabled={!p.reminder && !d.notify}
          onClick={async () => {
            if (
              !d.notify &&
              (!('Notification' in window) ||
                !('serviceWorker' in navigator) ||
                (await Notification.requestPermission()) !== 'granted')
            )
              return message(
                'Notifications unavailable or denied. Use calendar export.',
              )
            await edit((x) => {
              x.notify = !x.notify
            })
          }}
        >
          {d.notify ? 'Turn off alerts' : 'Enable browser alerts'}
        </button>
        <button
          disabled={!p.reminder}
          onClick={() => {
            try {
              saveFile('vyora-reminders.ics', calendar(d), 'text/calendar')
            } catch (e) {
              message(errorText(e))
            }
          }}
        >
          Export calendar
        </button>
      </section>
      <Backups />
    </div>
  )
}
export function Members() {
  const { user, message } = useGym(),
    [box, set] = useState<Reply>(),
    [list, show] = useState<Member[]>([]),
    [term, search] = useState(''),
    [reset, select] = useState<Member>(),
    [error, warn] = useState(''),
    [busy, wait] = useState(false)
  const call = (action: string, data: Record<string, unknown> = {}) =>
    post(action, { ...data, account: user.id })
  async function load() {
    try {
      warn('')
      const [requests, members] = await Promise.all([
        call('joinRequests'),
        call('members'),
      ])
      set(requests)
      show(members.members || [])
    } catch (e) {
      warn(errorText(e))
    }
  }
  useEffect(() => {
    void load()
  }, [])
  async function change(action: string, data: object) {
    if (busy) return
    try {
      wait(true)
      const r = await call(action, { ...data })
      select(undefined)
      await load()
      message(r.result || 'Saved')
      return true
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <div className="stack">
      <Title title="Members" sub="Gym owner">
        <button onClick={load}>Refresh</button>
      </Title>
      {error && <p role="alert">{error}</p>}
      <h2>Pending requests</h2>
      {!box ? (
        'Loading…'
      ) : !box.requests?.length ? (
        <p>No pending requests.</p>
      ) : (
        box.requests.map((r) => (
          <div key={r.request_id} className="row card">
            <span>
              {r.email}
              <p>{new Date(r.created_at * 1000).toLocaleDateString()}</p>
            </span>
            <div className="actions">
              {['approve', 'decline'].map((decision) => (
                <button
                  disabled={busy}
                  key={decision}
                  onClick={() => {
                    if (
                      decision === 'approve' ||
                      confirm('Decline this request?')
                    )
                      void change('reviewRequest', {
                        id: r.request_id,
                        decision,
                      })
                  }}
                >
                  {decision === 'approve' ? 'Approve' : 'Decline'}
                </button>
              ))}
            </div>
          </div>
        ))
      )}
      <details className="card">
        <summary>Email alerts · {box?.delivery}</summary>
        {box?.inbox ? (
          <div className="stack">
            <p>
              {box.inbox} · {box.provider} · {box.detail}
            </p>
            <button
              onClick={() => change('requestInbox', { email: box.inbox })}
            >
              Use verified inbox
            </button>
            <p>
              Enabling alerts sends a test and shares the verified address and a
              generic review link with {box.provider}. FormSubmit can retain
              submissions for 30 days. Confirm any activation email, then test.
            </p>
            <div className="actions">
              {box.delivery === 'off' ? (
                <button
                  onClick={() =>
                    change('ownerAlerts', {
                      operation: 'setup',
                      permission:
                        box.provider?.toLowerCase() + '-owner-alerts-v1',
                    })
                  }
                >
                  I agree · Enable alerts
                </button>
              ) : (
                <>
                  <button
                    onClick={() => change('ownerAlerts', { operation: 'test' })}
                  >
                    Send test
                  </button>
                  <button
                    onClick={() => change('ownerAlerts', { operation: 'off' })}
                  >
                    Disconnect
                  </button>
                </>
              )}
            </div>
            {box.senderSetup && (
              <form
                className="stack"
                onSubmit={(e) => {
                  const f = formData(e)
                  e.currentTarget.reset()
                  void change('ownerAlerts', {
                    operation: 'connectResend',
                    permission: 'resend-owner-alerts-v1',
                    ...f,
                  })
                }}
              >
                <label>
                  Resend sending-only key
                  <input name="sendingKey" type="password" required />
                </label>
                <p>
                  Send a test to your verified address through Resend and store
                  the key encrypted upon acceptance.
                </p>
                <button>Agree and test Resend</button>
              </form>
            )}
          </div>
        ) : (
          <p>
            Have your administrator verify and configure VYORA_OWNER_EMAIL. The
            queue works without email.
          </p>
        )}
      </details>
      <details className="card">
        <summary>Create password account</summary>
        <form
          className="stack"
          onSubmit={async (e) => {
            const form = e.currentTarget
            if (await change('create', formData(e))) form.reset()
          }}
        >
          <Username />
          <Password />
          <button disabled={busy}>Create member</button>
        </form>
      </details>
      <input
        type="search"
        placeholder="Search members"
        aria-label="Search members"
        onChange={(e) => search(e.target.value)}
      />
      {list
        .filter((m) =>
          (m.username + ' ' + m.name)
            .toLowerCase()
            .includes(term.toLowerCase()),
        )
        .map((m) => (
          <div key={m.id} className="card row">
            <div>
              {m.name || m.username}
              <p>
                {m.google ? 'Google' : m.username} ·{' '}
                {m.enabled ? 'Active' : 'Disabled'}
              </p>
            </div>
            <div className="actions">
              {!m.google && (
                <button onClick={() => select(m)}>Reset password</button>
              )}
              <button
                onClick={() => {
                  if (confirm('Change access and sign this member out?'))
                    void change('access', { id: m.id, enabled: !m.enabled })
                }}
              >
                {m.enabled ? 'Disable' : 'Enable'}
              </button>
            </div>
          </div>
        ))}
      {reset && (
        <Modal
          title={'Reset ' + reset.username}
          close={() => select(undefined)}
        >
          <form
            className="stack"
            onSubmit={(e) => change('reset', { id: reset.id, ...formData(e) })}
          >
            <Password />
            <button>Reset and revoke sessions</button>
          </form>
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </div>
  )
}
