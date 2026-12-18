import type { JWTVerifyGetKey } from 'jose'
import { sql, value, type Env, type Member, type Input } from './db'
import {
  Problem,
  requireThat,
  identity,
  googleKeys,
  sha,
  random,
  verifier,
  same,
  photoOK,
} from './security'
import { alertOwner, inbox } from './mail'
const lifetime = 30 * 86400,
  cookie = '__Host-vyora'
const pub = (m: Member) => ({
  id: m.id,
  username: m.username,
  name: m.name,
  role: m.role,
  photo: m.photo,
  google: !!m.google,
  vault: m.vault,
})
const headers = {
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
}
function reply(
  data: unknown,
  status = 200,
  token?: string,
  seconds = lifetime,
) {
  const h = new Headers(headers)
  if (token !== undefined)
    h.set(
      'Set-Cookie',
      cookie +
        '=' +
        token +
        '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' +
        (token ? seconds : 0),
    )
  return Response.json(data, { status, headers: h })
}
async function parse(req: Request) {
  const reader = req.body?.getReader(),
    decoder = new TextDecoder()
  let count = 0,
    body = ''
  try {
    while (reader) {
      const part = await reader.read()
      if (part.done) break
      count += part.value.byteLength
      if (count > 185000) {
        await reader.cancel()
        throw Error()
      }
      body += decoder.decode(part.value, { stream: true })
    }
    const data = JSON.parse(body + decoder.decode())
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error()
    return data as Input
  } catch {
    throw new Problem('Use a small JSON object.')
  }
}
function password(p: unknown): asserts p is string {
  requireThat(
    typeof p === 'string' && p.trim().length >= 10 && p.length <= 128,
    'Use 10–128 characters for your password.',
  )
}
const ended = 'Your session has ended. Sign in again.'
const changed = 'Already reviewed. Refresh the queue.'
async function handle(req: Request, env: Env, keys: JWTVerifyGetKey) {
  const url = new URL(req.url),
    action = url.pathname.slice(9),
    h = req.headers,
    origin = h.get('Origin')
  const native = h.get('X-Vyora-Native') === '1'
  requireThat(
    req.method === 'POST' &&
      h.get('X-Vyora-Client') === '1' &&
      /^application\/json\b/i.test(h.get('Content-Type') || ''),
    'Use a JSON POST from Vyora.',
    405,
  )
  requireThat(
    url.origin === env.VYORA_PUBLIC_URL &&
      (!origin || origin === url.origin) &&
      h.get('Sec-Fetch-Site') !== 'cross-site' &&
      (!native || (!origin && !h.has('cookie'))),
    'Invalid origin.',
    403,
  )
  const data = await parse(req),
    get = (k: string) => value(data, k)
  const token =
    (native
      ? h.get('X-Vyora-Session')
      : /(?:^|;\s*)__Host-vyora=([a-f0-9]{64})(?:;|$)/.exec(
          h.get('cookie') || '',
        )?.[1]) || ''
  const digest = /^[a-f0-9]{64}$/.test(token) ? await sha(token) : '',
    wait = await sha('wait:' + token)
  const now = Math.floor(Date.now() / 1000),
    q = sql(env),
    batch = env.DB.batch.bind(env.DB)
  async function limit(subject: string, max: number) {
    const row = await q(
      'INSERT INTO login_limits VALUES(?,1,?) ON CONFLICT(subject) DO UPDATE SET attempts=CASE WHEN until_time<=? THEN 1 ELSE attempts+1 END,until_time=CASE WHEN until_time<=? THEN excluded.until_time ELSE until_time END RETURNING attempts',
      await sha(subject),
      now + 600,
      now,
      now,
    ).first<{ attempts: number }>()
    requireThat(
      row && row.attempts <= max,
      'Too many attempts. Try in ten minutes.',
      429,
    )
  }
  async function login(m: Member) {
    const key = random()
    const result = await batch([
      q('DELETE FROM sessions WHERE digest=? OR expires_at<=?', digest, now),
      q(
        'DELETE FROM gym_google_challenges WHERE digest=? OR expires_at<=?',
        wait,
        now,
      ),
      q(
        'DELETE FROM login_limits WHERE subject=? OR until_time<=?',
        await sha('name:' + m.username),
        now,
      ),
      q(
        'INSERT INTO sessions SELECT ?,id,? FROM members WHERE id=? AND enabled=1 AND password_hash=?',
        await sha(key),
        now + lifetime,
        m.id,
        m.password_hash,
      ),
    ])
    requireThat(result[3].meta.changes, ended, 401)
    return reply(
      { user: pub(m), ...(native ? { token: key } : {}) },
      200,
      native ? undefined : key,
    )
  }
  const userSql =
    'SELECT m.*,EXISTS(SELECT 1 FROM gym_google WHERE member_id=m.id) google FROM members m '
  if (action === 'logout') {
    await batch([
      q('DELETE FROM sessions WHERE digest=?', digest),
      q('DELETE FROM gym_google_challenges WHERE digest=?', wait),
    ])
    return reply({ ok: true }, 200, native ? undefined : '')
  }
  const account = async () =>
    digest
      ? await q(
          userSql +
            'JOIN sessions s ON s.member_id=m.id WHERE m.enabled=1 AND s.digest=? AND s.expires_at>?',
          digest,
          now,
        ).first<Member>()
      : null
  if (action === 'session') {
    const user = await account()
    return reply({
      user: user ? pub(user) : null,
      google: !!env.VYORA_GOOGLE_CLIENT_ID,
      activated: !!(await q('SELECT singleton FROM bootstrap').first()),
    })
  }
  if (action === 'membershipStatus') {
    if (!digest || native) return reply({ stage: 'idle' })
    const row = await q(
      "SELECT status, g.member_id id FROM gym_google_challenges c JOIN gym_google g ON c.kind='wait:'||g.request_id WHERE digest=? AND expires_at>?",
      wait,
      now,
    ).first<{ id: string; status: string }>()
    if (!row || row.status !== 'approved')
      return reply({ stage: row?.status || 'idle' })
    const member = await q(
      userSql + 'WHERE m.id=? AND m.enabled=1',
      row.id,
    ).first<Member>()
    if (!member) return reply({ stage: 'paused' })
    const won = await q(
      'DELETE FROM gym_google_challenges WHERE digest=? AND expires_at>? RETURNING digest',
      wait,
      now,
    ).first()
    return won ? login(member) : reply({ stage: 'idle' })
  }
  if (action.startsWith('google')) {
    await limit('google:' + (h.get('CF-Connecting-IP') || 'local'), 180)
    if (action === 'googleCode') {
      requireThat(native, 'Use the mobile app.', 403)
      const code = get('code').replace(/[\s-]/g, '').toLowerCase()
      const row = await q(
        "DELETE FROM gym_google_challenges WHERE digest=? AND expires_at>? AND kind='mobile' RETURNING member_id",
        await sha('code:' + code),
        now,
      ).first<{ member_id: string }>()
      const m =
        row &&
        (await q(
          userSql + 'WHERE m.id=? AND m.enabled=1',
          row.member_id,
        ).first<Member>())
      requireThat(m?.google, 'Invalid or expired phone code.', 403)
      return login(m)
    }
    const client = env.VYORA_GOOGLE_CLIENT_ID
    requireThat(
      client && /^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(client),
      'Google is not configured for this gym. Use your username or ask the owner for access.',
      503,
    )
    requireThat(!native, 'Continue in your system browser.', 403)
    if (action === 'googleStart') {
      const kind = get('intent') || 'continue'
      requireThat(
        ['continue', 'login', 'join', 'nativeLogin', 'nativeJoin'].includes(
          kind,
        ),
      )
      const nonce = random()
      await batch([
        q('DELETE FROM gym_google_challenges WHERE expires_at<=?', now),
        q(
          'INSERT INTO gym_google_challenges(digest,kind,expires_at) VALUES(?,?,?)',
          await sha('nonce:' + nonce),
          kind,
          now + 600,
        ),
      ])
      return reply({ clientId: client, nonce })
    }
    requireThat(action === 'googleFinish', 'Unknown action.', 404)
    const who = await identity(get('credential'), client, keys)
    const challenge = await q(
      'DELETE FROM gym_google_challenges WHERE digest=? AND expires_at>? RETURNING kind',
      await sha('nonce:' + who.nonce),
      now,
    ).first<{ kind: string }>()
    requireThat(challenge, 'Google challenge expired. Try again.', 403)
    if (!['login', 'nativeLogin'].includes(challenge.kind))
      await q(
        "INSERT OR IGNORE INTO gym_google(subject,request_id,email,status,created_at) VALUES(?,?,?,'pending',?)",
        who.sub,
        crypto.randomUUID(),
        who.email,
        now,
      ).run()
    const row = await q(
      'SELECT status,request_id,member_id FROM gym_google WHERE subject=?',
      who.sub,
    ).first<{ request_id: string; member_id: string; status: string }>()
    if (!row || row.status === 'denied')
      return reply({ stage: row?.status || 'unknown' })
    if (row.status === 'pending') {
      const proof = random()
      await batch([
        q('DELETE FROM sessions WHERE digest=?', digest),
        q('DELETE FROM gym_google_challenges WHERE digest=?', wait),
        q(
          'INSERT INTO gym_google_challenges(digest,kind,expires_at) VALUES(?,?,?)',
          await sha('wait:' + proof),
          'wait:' + row.request_id,
          now + 86400,
        ),
      ])
      const sent = await alertOwner(env, row.request_id, now).catch(() => false)
      return reply({ stage: 'pending', sent }, 200, proof, 86400)
    }
    const member = await q(
      userSql + 'WHERE m.id=? AND m.enabled=1',
      row.member_id,
    ).first<Member>()
    if (!member) return reply({ stage: 'paused' })
    if (challenge.kind === 'nativeLogin') {
      const code = random().slice(0, 16)
      await q(
        "INSERT INTO gym_google_challenges VALUES(?,'mobile',?,?)",
        await sha('code:' + code),
        now + 120,
        member.id,
      ).run()
      return reply({ stage: 'device', code: code.match(/.{4}/g)!.join('-') })
    }
    return login(member)
  }
  const username = get('username').toLowerCase(),
    pw = data.password
  if (['activate', 'create', 'login'].includes(action)) {
    await limit('address:' + (h.get('CF-Connecting-IP') || 'local'), 90)
    requireThat(
      /^[a-z0-9][a-z0-9._-]{2,31}$/.test(username),
      'Use a 3–32 character username starting with a letter or number.',
    )
    password(pw)
    if (action === 'create') {
      const m = await account()
      requireThat(
        m && m.id === data.account && m.role === 'owner',
        'Owner required.',
        403,
      )
    } else await limit('name:' + username, 10)
    if (action === 'login') {
      const m = await q(
        userSql + 'WHERE m.username=?',
        username,
      ).first<Member>()
      const hash = await verifier(pw, m?.salt || '0'.repeat(64), m?.verifier)
      requireThat(
        same(hash, m?.password_hash) && m?.enabled && !m.google,
        'Check your credentials or contact the gym owner.',
        403,
      )
      if (m.verifier === 1) {
        const salt = random(),
          upgraded = await verifier(pw, salt)
        const ok = await q(
          'UPDATE members SET salt=?,password_hash=?,verifier=2 WHERE id=? AND password_hash=?',
          salt,
          upgraded,
          m.id,
          hash,
        ).run()
        requireThat(ok.meta.changes, 'Account changed. Retry.', 409)
        m.password_hash = upgraded
      }
      return login(m)
    }
    const setup = action === 'activate'
    if (setup) {
      requireThat(
        !(await q('SELECT singleton FROM bootstrap').first()),
        'Owner setup is complete.',
        409,
      )
      requireThat(
        get('code').length >= 32 &&
          same(await sha(get('code')), env.VYORA_SETUP_DIGEST),
        'Invalid setup credential.',
        403,
      )
    }
    const salt = random(),
      hash = await verifier(pw, salt)
    const created = await q(
      'INSERT OR IGNORE INTO members(id,username,role,salt,password_hash,vault,created_at,verifier) SELECT ?,?,?,?,?,?,?,2 WHERE ?=0 OR NOT EXISTS(SELECT 1 FROM bootstrap) RETURNING *',
      crypto.randomUUID(),
      username,
      setup ? 'owner' : 'member',
      salt,
      hash,
      random(),
      now,
      Number(setup),
    ).first<Member>()
    requireThat(
      created,
      setup ? 'Owner setup is complete.' : 'Username already in use.',
      409,
    )
    return setup ? login(created) : reply({ ok: true }, 201)
  }
  const me = await account()
  requireThat(me && data.account === me.id, ended, 401)
  if (action === 'check') return reply({ ok: true })
  if (action === 'profile') {
    const name = get('name'),
      photo = data.photo
    requireThat(
      typeof data.name === 'string' &&
        name.length <= 35 &&
        !/[\u0000-\u001f]/u.test(name) &&
        typeof photo === 'string' &&
        photoOK(photo),
      'Use a short name and a 320 × 320 JPEG.',
    )
    await q(
      'UPDATE members SET name=?,photo=? WHERE id=?',
      name,
      photo,
      me.id,
    ).run()
    return reply({ name, photo })
  }
  if (action === 'password') {
    requireThat(!me.google, 'Manage credentials through Google.', 403)
    password(pw)
    password(data.current)
    await limit('password:' + me.id, 8)
    requireThat(
      same(
        await verifier(data.current, me.salt, me.verifier),
        me.password_hash,
      ),
      'Current password is incorrect.',
      403,
    )
    const salt = random()
    const r = await batch([
      q(
        'UPDATE members SET password_hash=?,salt=?,verifier=2 WHERE id=? AND password_hash=?',
        await verifier(pw, salt),
        salt,
        me.id,
        me.password_hash,
      ),
      q('DELETE FROM sessions WHERE member_id=? AND digest<>?', me.id, digest),
    ])
    requireThat(r[0].meta.changes, ended, 401)
    return reply({ ok: true })
  }
  requireThat(me.role === 'owner', 'Owner required.', 403)
  if (['joinRequests', 'ownerAlerts', 'requestInbox'].includes(action))
    return reply(await inbox(env, action, data, now))
  const id = get('id')
  if (action === 'reviewRequest') {
    requireThat(data.decision === 'approve' || data.decision === 'decline')
    if (data.decision === 'approve') {
      const uid = crypto.randomUUID()
      const result = await batch([
        q(
          "INSERT INTO members(id,username,role,password_hash,salt,vault,created_at) SELECT ?,?,'member',?,?,?,? FROM gym_google WHERE request_id=? AND status='pending'",
          uid,
          'google-' + random().slice(0, 20),
          random(),
          random(),
          random(),
          now,
          id,
        ),
        q(
          "UPDATE gym_google SET status='approved',member_id=?,decided_at=?,decided_by=? WHERE request_id=? AND status='pending'",
          uid,
          now,
          me.id,
          id,
        ),
      ])
      requireThat(result[1].meta.changes, changed, 409)
    } else {
      const result = await q(
        "UPDATE gym_google SET status='denied',decided_at=?,decided_by=? WHERE request_id=? AND status='pending'",
        now,
        me.id,
        id,
      ).run()
      requireThat(result.meta.changes, changed, 409)
    }
    return reply({ ok: true })
  }
  if (action === 'members')
    return reply({
      members: (
        await q(
          "SELECT m.id,username,enabled,COALESCE(g.email,m.name) name,g.subject IS NOT NULL google FROM members m LEFT JOIN gym_google g ON m.id=g.member_id WHERE role='member' ORDER BY username",
        ).all()
      ).results,
    })
  requireThat(action === 'access' || action === 'reset', 'Unknown action.', 404)
  const m = await q(
    userSql + "WHERE m.id=? AND role='member'",
    id,
  ).first<Member>()
  requireThat(m, 'Member not found.', 404)
  let update
  if (action === 'reset') {
    requireThat(!m.google, 'Google manages this password.')
    password(pw)
    const salt = random()
    update = q(
      'UPDATE members SET salt=?,password_hash=?,verifier=2 WHERE id=? AND password_hash=?',
      salt,
      await verifier(pw, salt),
      id,
      m.password_hash,
    )
  } else {
    requireThat(typeof data.enabled === 'boolean')
    update = q(
      'UPDATE members SET enabled=? WHERE id=? AND enabled=?',
      Number(data.enabled),
      id,
      m.enabled,
    )
  }
  const result = await batch([
    update,
    q('DELETE FROM sessions WHERE member_id=?', id),
    q(
      "DELETE FROM gym_google_challenges WHERE member_id=? OR kind IN (SELECT 'wait:'||request_id FROM gym_google WHERE member_id=?)",
      id,
      id,
    ),
    q(
      'DELETE FROM login_limits WHERE subject IN (?,?)',
      await sha('name:' + m.username),
      await sha('password:' + id),
    ),
  ])
  requireThat(result[0].meta.changes, 'Account changed. Refresh.', 409)
  return reply({ ok: true })
}
export async function api(
  req: Request,
  env: Env,
  keys = googleKeys as JWTVerifyGetKey,
) {
  try {
    return await handle(req, env, keys)
  } catch (e) {
    const p =
      e instanceof Problem
        ? e
        : new Problem('Account service unavailable. Please retry.', 503)
    return reply({ error: p.message, user: null }, p.status)
  }
}
export default {
  async fetch(req: Request, env: Env) {
    const url = new URL(req.url)
    if (url.pathname.startsWith('/api/gym/')) return api(req, env)
    if (url.pathname === '/gym-owner' || url.pathname === '/gym-owner/')
      url.pathname = '/'
    return env.ASSETS!.fetch(url.href)
  },
}
