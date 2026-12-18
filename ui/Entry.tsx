import { useEffect, useState, useRef } from 'react'
import { ArrowRight, CheckCircle2, Clock, ShieldCheck } from 'lucide-react'
import { native, post, host, type Reply } from '../device/api'
import { Brand, Password, Username, formData, errorText } from './shared'
import type { User } from '../core/model'
type Google = {
  initialize: (o: {
    client_id: string
    nonce: string
    callback: (r: { credential: string }) => void
  }) => void
  renderButton: (el: HTMLElement, o: object) => void
}
declare global {
  interface Window {
    google?: { accounts: { id: Google } }
  }
}
async function google() {
  if (!window.google)
    await new Promise<void>((resolve, reject) => {
      const el = document.createElement('script')
      const fail = () => {
        el.remove()
        reject(
          Error('Google was blocked or did not load. Check your connection.'),
        )
      }
      const timer = setTimeout(fail, 14000)
      el.onload = () => {
        clearTimeout(timer)
        resolve()
      }
      el.onerror = () => {
        clearTimeout(timer)
        fail()
      }
      el.src = 'https://accounts.google.com/gsi/client'
      document.head.append(el)
    })
  return window.google!.accounts.id
}
const screens: Record<string, string[]> = {
  pending: [
    'Awaiting approval',
    'The gym owner has your request. Keep this page open or return in this browser within 24 hours.',
  ],
  denied: ['Request declined', 'Contact your gym owner to discuss access.'],
  paused: ['Access paused', 'Ask the owner to enable your membership.'],
  expired: [
    'Request expired',
    'Continue with Google again to check your request.',
  ],
  device: ['Your phone code', 'Enter this code in the app within two minutes.'],
  unknown: [
    'Request access',
    'Sign in on the web first and wait for approval.',
  ],
}
export default function Entry({
  enter,
  config,
  notice,
}: {
  enter: (u: User) => void
  config: Reply
  notice: string
}) {
  const setup = location.pathname.startsWith('/gym-owner') && !config.activated
  const [stage, set] = useState(config.stage || ''),
    [error, warn] = useState(notice),
    [busy, wait] = useState(false),
    [retry, again] = useState(0),
    [code, pin] = useState(''),
    [ready, show] = useState(false)
  const holder = useRef<HTMLDivElement>(null)
  const phone = new URLSearchParams(location.search).has('phone')
  function resolve(r: Reply) {
    if (r.user) return enter(r.user)
    if (r.stage) {
      set(r.stage === 'idle' ? 'expired' : r.stage)
      pin(r.code || '')
    }
  }
  async function run(action: string, data: Record<string, unknown>) {
    if (busy) return
    wait(true)
    warn('')
    try {
      resolve(await post(action, data))
    } catch (e) {
      warn(errorText(e))
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    if (!config.google || stage || setup || native) return
    let active = true,
      timer: number
    show(false)
    Promise.all([
      google(),
      post('googleStart', { intent: phone ? 'nativeLogin' : 'continue' }),
    ])
      .then(([g, r]) => {
        if (!active || !holder.current) return
        const el = holder.current
        g.initialize({
          client_id: r.clientId!,
          nonce: r.nonce!,
          callback: ({ credential }) => {
            if (active) void run('googleFinish', { credential })
          },
        })
        el.replaceChildren()
        g.renderButton(el, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          shape: 'pill',
          text: 'continue_with',
          width: Math.min(
            400,
            el.clientWidth || el.parentElement?.clientWidth || 300,
          ),
        })
        show(true)
        timer = window.setTimeout(() => again((v) => v + 1), 540000)
      })
      .catch((e) => {
        if (active) warn(errorText(e))
      })
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [config.google, retry, stage, setup, phone])
  useEffect(() => {
    if (stage !== 'pending') return
    let active = true,
      delay = 2500,
      timer: number,
      running = false
    async function poll() {
      if (!active || document.hidden || running) return
      running = true
      clearTimeout(timer)
      try {
        let r = await post('membershipStatus')
        if (r.stage === 'idle') {
          const s = await post('session')
          if (s.user) r = s
        }
        if (active) {
          warn('')
          resolve(r)
        }
      } catch (e) {
        if (active) warn(errorText(e))
      } finally {
        running = false
        if (active) {
          timer = window.setTimeout(poll, delay)
          delay = Math.min(delay * 1.4, 30000)
        }
      }
    }
    void poll()
    document.addEventListener('visibilitychange', poll)
    return () => {
      active = false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [stage])
  const [heading, copy] =
    screens[stage] ||
    (setup
      ? [
          'Set up your gym',
          'Use the private setup code to create your owner account.',
        ]
      : [
          'Log in to Vyora',
          config.google
            ? 'New here? Continue with Google to request gym access.'
            : 'Use your gym account. New here? Ask the owner for access.',
        ])
  return (
    <main className="entry">
      <div className="athlete">
        <Brand />
        <span className="motto">SHOW UP FOR YOU</span>
      </div>
      <div className="access">
        <div className="stack">
          {stage === 'pending' ? (
            <Clock className="accent" />
          ) : setup ? (
            <ShieldCheck className="accent" />
          ) : stage === 'device' ? (
            <CheckCircle2 />
          ) : null}
          <div>
            <h1>
              {heading}
              <em>.</em>
            </h1>
            <p>{copy}</p>
          </div>
          {stage ? (
            <>
              {code && <h2>{code}</h2>}
              {stage === 'pending' && (
                <button
                  disabled={busy}
                  className="primary"
                  onClick={() => run('membershipStatus', {})}
                >
                  Check approval
                </button>
              )}
              <button
                onClick={async () => {
                  try {
                    await post('logout')
                    location.replace('/')
                  } catch (e) {
                    warn(errorText(e))
                  }
                }}
              >
                Back to sign in
              </button>
            </>
          ) : (
            <>
              {!setup && (
                <>
                  {native ? (
                    <>
                      {host && (
                        <a
                          className="button"
                          href={host + '/?phone=1'}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open Google in browser
                        </a>
                      )}
                      <form onSubmit={(e) => run('googleCode', formData(e))}>
                        <label>
                          One-time phone code
                          <input name="code" required />
                        </label>
                        <button>Verify phone code</button>
                      </form>
                    </>
                  ) : (
                    <>
                      <div
                        ref={holder}
                        className="google"
                        aria-hidden={!ready}
                        hidden={!config.google}
                      />
                      {!ready && (
                        <button
                          className="white"
                          disabled={busy || !config.google}
                          onClick={async () => {
                            warn('')
                            if (!config.google) {
                              try {
                                await post('googleStart', {
                                  intent: 'continue',
                                })
                                location.reload()
                              } catch (e) {
                                warn(errorText(e))
                              }
                            } else again((v) => v + 1)
                          }}
                        >
                          <span className="g">G</span>Continue with Google
                          {!config.google && <span> · Setup pending</span>}
                        </button>
                      )}
                      {ready && (
                        <details>
                          <summary>Popup closed or blocked?</summary>
                          <p>Allow popups and try again.</p>
                          <button onClick={() => again((n) => n + 1)}>
                            Refresh Google sign-in
                          </button>
                        </details>
                      )}
                    </>
                  )}
                  <div className="or">or use your gym login</div>
                </>
              )}
              <form
                className="stack"
                onSubmit={(e) => run(setup ? 'activate' : 'login', formData(e))}
              >
                {setup && (
                  <label>
                    Private setup code
                    <input
                      required
                      name="code"
                      type="password"
                      autoComplete="off"
                    />
                  </label>
                )}
                <Username />
                <Password current={!setup} />
                <button disabled={busy} className="primary">
                  {busy
                    ? 'Checking…'
                    : setup
                      ? 'Create owner account'
                      : 'Log in'}
                  <ArrowRight />
                </button>
              </form>
              {!setup && (
                <details>
                  <summary>Need help signing in?</summary>
                  <p>
                    Ask your gym owner to create or reset a password account.
                    Google members recover access through Google.
                  </p>
                </details>
              )}
            </>
          )}
          {error && (
            <div role="alert">
              {error}{' '}
              <button className="link" onClick={() => location.reload()}>
                Retry
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
