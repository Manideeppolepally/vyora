'use client'
import { useState, useEffect, useRef } from 'react'
import {
  CalendarDays,
  House,
  ChartNoAxesCombined,
  UserRound,
  Dumbbell,
  Activity,
  History,
  BookOpen,
  Users,
  WifiOff,
  CloudOff,
} from 'lucide-react'
import Entry from '../ui/Entry'
import { Brand, Context, type Edit, errorText } from '../ui/shared'
import { post, native, lock, type Reply } from '../device/api'
import { Vault } from '../device/vault'
import { remind } from '../device/reminders'
import { begin, local, type Data, type User } from '../core/model'
import { Today, Planner, Library } from '../ui/Plan'
import { Train, HistoryPage } from '../ui/Train'
import { Insights, Daily } from '../ui/Insights'
import { Settings, Members, Health } from '../ui/Settings'
import { disconnect } from '../device/health'
const links = [
  ['today', 'Today', House],
  ['planner', 'Plan', CalendarDays],
  ['library', 'Exercises', BookOpen],
  ['train', 'Train', Dumbbell],
  ['history', 'History', History],
  ['progress', 'Progress', ChartNoAxesCombined],
  ['steps', 'Activity', Activity],
  ['settings', 'Profile', UserRound],
  ['members', 'Members', Users],
] as const
const path = () => location.hash.slice(1) || 'today'
const go = (to: string) => {
  location.hash = to
}
const signal = (msg: string) => {
  if ('BroadcastChannel' in window) {
    const c = new BroadcastChannel('vyora.access')
    c.postMessage(msg)
    c.close()
  }
}
export default function App() {
  const [user, update] = useState<User>(),
    [config, configure] = useState<Reply>(),
    [notice, warn] = useState('')
  function enter(u: User) {
    if (location.pathname !== '/') history.replaceState(null, '', '/')
    if (
      new URLSearchParams(location.search).get('review') === 'members' &&
      u.role === 'owner'
    )
      history.replaceState(null, '', '/#members')
    update(u)
    signal('signin')
  }
  useEffect(() => {
    let active = true
    const restore = async () => {
      try {
        if (localStorage.getItem('vyora.logout')) {
          await post('logout')
          localStorage.removeItem('vyora.logout')
        }
        const r = await post('session')
        if (!active) return
        if (r.user) {
          enter(r.user)
          return
        }
        const pending = native ? {} : await post('membershipStatus')
        if (!active) return
        if (pending.user) enter(pending.user)
        else
          configure({
            ...r,
            stage: pending.stage === 'idle' ? '' : pending.stage,
          })
      } catch (e) {
        if (active) {
          warn(errorText(e))
          configure({})
        }
      }
    }
    void restore()
    if (
      !native &&
      'serviceWorker' in navigator &&
      process.env.NODE_ENV === 'production'
    )
      navigator.serviceWorker
        .register('/sw.js')
        .catch(() => warn('Offline cache unavailable.'))
    return () => {
      active = false
    }
  }, [])
  async function logout() {
    try {
      localStorage.setItem('vyora.logout', '1')
    } catch {
      /* memory lock still applies */
    }
    signal('logout')
    lockScreens()
    try {
      await post('logout')
      localStorage.removeItem('vyora.logout')
      configure(await post('session'))
      warn('')
    } catch {
      warn('Locked locally. Reconnect to finish signing out.')
    }
    lock()
  }
  function lockScreens() {
    update(undefined)
    configure({})
    history.replaceState(null, '', '/')
    void disconnect().catch(() => {})
  }
  useEffect(() => {
    function expired() {
      lockScreens()
      lock()
      warn('Your session ended. Sign in again.')
    }
    const channel =
      'BroadcastChannel' in window ? new BroadcastChannel('vyora.access') : null
    if (channel)
      channel.onmessage = ({ data }) => {
        if (data === 'logout') expired()
        else if (data === 'signin' && !user) location.reload()
        else if (data === 'signin') void check()
      }
    async function check() {
      if (user && navigator.onLine && !document.hidden)
        try {
          await post('check', { account: user.id })
        } catch {
          /* offline changes remain local */
        }
    }
    const timer = setInterval(check, 60000)
    window.addEventListener('locked', expired)
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      channel?.close()
      window.removeEventListener('locked', expired)
      window.removeEventListener('online', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [user])
  if (user) return <Home key={user.id} {...{ user, update, logout }} />
  return config ? (
    <Entry enter={enter} config={config} notice={notice} />
  ) : (
    <div className="center">
      <Brand />
      <p>Opening your gym…</p>
    </div>
  )
}
function Home({
  user,
  update,
  logout,
}: {
  user: User
  update: (u: User) => void
  logout: () => Promise<void>
}) {
  const [hash, navigate] = useState(path),
    [d, set] = useState<Data>(),
    [error, fail] = useState(''),
    [msg, message] = useState(''),
    [pending, saving] = useState(0),
    [offline, network] = useState(!navigator.onLine),
    [today, date] = useState(local())
  const latest = useRef<Data | undefined>(undefined),
    vault = useRef<Vault | null>(null),
    channel = useRef<BroadcastChannel | null>(null),
    version = useRef(0)
  const [raw, part = ''] = hash.split('/'),
    route =
      raw === 'overview'
        ? 'today'
        : raw === 'mobile'
          ? 'settings'
          : raw === 'calories'
            ? 'steps'
            : raw === 'members' && user.role !== 'owner'
              ? 'today'
              : raw
  useEffect(() => {
    const onRoute = () => {
      navigate(path())
      window.scrollTo(0, 0)
    }
    const online = () => network(!navigator.onLine)
    window.addEventListener('hashchange', onRoute)
    window.addEventListener('online', online)
    window.addEventListener('offline', online)
    const v = new Vault(user)
    vault.current = v
    const bc = 'BroadcastChannel' in window ? new BroadcastChannel(v.id) : null
    channel.current = bc
    let mounted = true
    async function load() {
      try {
        const data = await v.load(user.role === 'owner')
        if (mounted) {
          latest.current = data
          set(data)
        }
      } catch {
        if (mounted)
          fail(
            'This device vault could not be read. Your copy has been kept. Check the account, storage permissions and key.',
          )
      }
    }
    void load()
    if (bc)
      bc.onmessage = () => {
        if (mounted)
          fail('Another tab saved changes. Reload before continuing.')
      }
    const timer = setInterval(() => {
      date(local())
      if (latest.current)
        void remind(latest.current, user.id).catch(() =>
          message('Reminder unavailable. Check notification permissions.'),
        )
    }, 20000)
    return () => {
      mounted = false
      clearInterval(timer)
      v.close()
      bc?.close()
      window.removeEventListener('hashchange', onRoute)
      window.removeEventListener('online', online)
      window.removeEventListener('offline', online)
    }
  }, [user.id])
  useEffect(() => {
    if (d?.live) window.dispatchEvent(new Event('training'))
  }, [!!d?.live])
  useEffect(() => {
    if (msg) {
      const t = setTimeout(() => message(''), 3500)
      return () => clearTimeout(t)
    }
  }, [msg])
  useEffect(() => {
    if (!error && !pending) return
    const block = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', block)
    return () => window.removeEventListener('beforeunload', block)
  }, [error, pending])
  const edit: Edit = async (change, atomic = false) => {
    if (!latest.current || !vault.current) return false
    const prior = latest.current,
      next = structuredClone(prior),
      n = ++version.current
    try {
      change(next)
    } catch (e) {
      message(errorText(e))
      return false
    }
    latest.current = next
    if (!atomic) set(next)
    saving((k) => k + 1)
    try {
      await vault.current.save(next)
      if (version.current === n) {
        if (atomic) set(next)
        fail('')
      }
      channel.current?.postMessage('save')
      return true
    } catch (e) {
      if (
        n === version.current &&
        (atomic ||
          (prior.live && !next.live) ||
          prior.history.length !== next.history.length ||
          (prior.plan !== null && next.plan === null))
      ) {
        latest.current = prior
        set(prior)
      }
      fail(
        'Save failed. ' +
          (e instanceof Error && e.message.includes('tab')
            ? e.message
            : 'Free space or check storage permissions and retry.'),
      )
      return false
    } finally {
      saving((k) => k - 1)
    }
  }
  const warning = error && (
    <div className="alert" role="alert">
      {error}
      <div className="actions">
        {d && <button onClick={() => edit(() => {})}>Retry save</button>}
        <button
          onClick={() => {
            fail('')
            setTimeout(() => location.reload(), 100)
          }}
        >
          Reload
        </button>
        <button onClick={logout}>Log out</button>
      </div>
    </div>
  )
  if (!d)
    return (
      <div className="center">{warning || 'Opening your encrypted vault…'}</div>
    )
  const pages: Record<string, React.ReactNode> = {
    today: <Today />,
    planner: <Planner />,
    library: <Library />,
    train: <Train />,
    history: <HistoryPage />,
    steps: <Daily />,
    progress: <Insights />,
    settings: <Settings />,
    members: <Members />,
  }
  return (
    <Context.Provider
      value={{
        d,
        user,
        update,
        logout,
        edit,
        route,
        part,
        go,
        message,
        start: (r, day = null) => {
          if (!latest.current?.live && r.ex.length)
            void edit((x) => {
              x.live = begin(r, day)
            })
          go('train')
        },
      }}
    >
      <div className="shell" data-live={d.live ? 'yes' : undefined}>
        <aside>
          <a href="#today">
            <Brand />
          </a>
          <nav>
            {links
              .filter(([key]) => key !== 'members' || user.role === 'owner')
              .map(([key, label, Icon]) => (
                <a
                  key={key}
                  className={
                    ['library', 'steps', 'history', 'members'].includes(key)
                      ? 'desktop'
                      : ''
                  }
                  aria-current={key === route ? 'page' : undefined}
                  href={'#' + key}
                >
                  <Icon />
                  {key === 'train' && d.live ? 'Resume' : label}
                </a>
              ))}
          </nav>
          <a className="account" href="#settings">
            {user.photo ? <img src={user.photo} alt="" /> : <UserRound />}
            {user.name || user.username}
          </a>
        </aside>
        <main className="main" key={today}>
          <div className="mobile row">
            <Brand />
            <a aria-label="Profile" href="#settings">
              <UserRound />
            </a>
          </div>
          {offline && (
            <p className="row">
              <WifiOff /> Offline · Changes stay on this device
            </p>
          )}
          {warning}
          {pages[route] || <Today />}
          <Health hidden={route !== 'settings'} />
          {pending > 0 && (
            <span className="saving" role="status">
              <CloudOff size={14} /> Saving…
            </span>
          )}
          {msg && (
            <div className="toast" role="status">
              {msg}
            </div>
          )}
        </main>
      </div>
    </Context.Provider>
  )
}
