import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { database, gym, password, setup } from './gym'
import { random, sha, verifier } from '../worker/security'
import { pbkdf2Sync } from 'node:crypto'
test('v1 upgrade retains original vault, salt and sessions, closes setup', async () => {
  const db = database(true),
    salt = random(),
    vault = random()
  let key: Uint8Array = Buffer.from(password)
  for (let i = 0; i < 6; i++)
    key = pbkdf2Sync(key, salt + '.' + i, 100000, 32, 'sha256')
  assert.equal(
    await verifier(password, salt, 1),
    Buffer.from(key).toString('hex'),
  )
  db.prepare(
    "INSERT INTO members(id,username,role,salt,vault,password_hash,created_at) VALUES('one','legacy','owner',?,?,?,1)",
  ).run(salt, vault, Buffer.from(key).toString('hex'))
  db.exec(readFileSync('drizzle/0004_access.sql', 'utf8'))
  const g = await gym(db)
  assert.equal((await g.activate()).status, 409)
  const login = await g.send('login', { username: 'legacy', password })
  assert.equal(login.body.user.vault, vault)
  assert.equal(db.prepare('SELECT verifier FROM members').get()?.verifier, 2)
  assert.equal(
    db.prepare('SELECT digest FROM sessions').get()?.digest,
    await sha(login.cookie.split('=')[1]),
  )
})
test('concurrent activation, access controls, password rotation, disabling, expiry and limits', async () => {
  const g = await gym()
  assert.equal(
    (
      await g.send('activate', {
        username: 'owner',
        password,
        code: setup + 'x',
      })
    ).status,
    403,
  )
  const attempts = await Promise.all([g.activate(), g.activate()])
  assert.deepEqual(attempts.map((x) => x.status).sort(), [200, 409])
  const o = attempts.find((x) => x.status === 200)!,
    account = o.body.user.id
  assert.match(
    o.headers.get('set-cookie') || '',
    /__Host-vyora=.*Secure; HttpOnly; SameSite=Lax; Max-Age=2592000/,
  )
  assert.equal(
    (
      await g.send('members', { account }, o.cookie, {
        Origin: 'https://other.test',
      })
    ).status,
    403,
  )
  assert.equal(
    (await g.send('reset', { account, id: account, password }, o.cookie))
      .status,
    404,
  )
  const m = { username: 'member', password }
  await g.send('create', { account, ...m }, o.cookie)
  const login = await g.send('login', m),
    other = await g.send('login', m),
    id = login.body.user.id
  assert.equal(
    (await g.send('members', { account: id }, login.cookie)).status,
    403,
  )
  assert.equal((await g.send('check', { account }, login.cookie)).status, 401)
  assert.equal(
    (
      await g.send(
        'profile',
        { account: id, name: 'Sam', photo: 'not a photo' },
        login.cookie,
      )
    ).status,
    400,
  )
  assert.equal(
    (
      await g.send(
        'profile',
        { account: id, name: 'Sam', photo: '' },
        login.cookie,
      )
    ).status,
    200,
  )
  assert.equal(
    (
      await g.send(
        'password',
        { account: id, current: password, password: password + '1' },
        login.cookie,
      )
    ).status,
    200,
  )
  assert.equal((await g.send('session', {}, other.cookie)).body.user, null)
  await g.send('reset', { account, id, password }, o.cookie)
  assert.equal(
    (await g.send('check', { account: id }, login.cookie)).status,
    401,
  )
  const t = await g.send('login', m)
  assert.equal(t.body.user.vault, login.body.user.vault)
  assert.doesNotMatch(
    JSON.stringify((await g.send('members', { account }, o.cookie)).body),
    /vault|password|salt/,
  )
  await g.send('access', { account, id, enabled: false }, o.cookie)
  assert.equal((await g.send('session', {}, t.cookie)).body.user, null)
  assert.equal((await g.send('login', m)).status, 403)
  g.db.exec('UPDATE sessions SET expires_at=1')
  assert.equal((await g.send('check', { account }, o.cookie)).status, 401)
  for (let i = 0; i < 10; i++)
    await g.send('activate', { username: 'limits', code: 'bad', password })
  assert.equal(
    (await g.send('activate', { username: 'limits', code: 'bad', password }))
      .status,
    429,
  )
})
test('verified subject only, repeated sign-in, mail failure, approval race, single-use waiting cookie and native code', async (t) => {
  const g = await gym(),
    o = await g.activate(),
    account = o.body.user.id
  g.env.VYORA_OWNER_EMAIL = 'owner@example.invalid'
  g.env.VYORA_MAIL_FROM = 'gym@example.invalid'
  g.env.RESEND_API_KEY = random()
  let failed = false
  const fake = t.mock.method(
    globalThis,
    'fetch',
    async (_url: string, init: RequestInit) => {
      assert.doesNotMatch(String(init.body), /fixture@|wait:|token|vault/)
      return Response.json({ id: 'fake' }, { status: failed ? 500 : 200 })
    },
  )
  const owner = (action: string, data = {}) =>
    g.send(action, { account, ...data }, o.cookie)
  await owner('requestInbox', { email: g.env.VYORA_OWNER_EMAIL })
  assert.equal(
    (
      await owner('ownerAlerts', {
        operation: 'setup',
        permission: 'resend-owner-alerts-v1',
      })
    ).status,
    200,
  )
  failed = true
  const r = await g.google('first'),
    again = await g.google('first')
  assert.equal(fake.mock.callCount(), 2)
  assert.equal(r.body.stage, 'pending')
  assert.equal((await g.send('session', {}, r.cookie)).body.user, null)
  const queue = await owner('joinRequests')
  assert.equal(queue.body.requests.length, 1)
  const review = () =>
    owner('reviewRequest', {
      id: queue.body.requests[0].request_id,
      decision: 'approve',
    })
  assert.deepEqual(
    (await Promise.all([review(), review()])).map((v) => v.status).sort(),
    [200, 409],
  )
  assert.equal((await owner('members')).body.members.length, 1)
  const check = () => g.send('membershipStatus', {}, again.cookie)
  assert.equal((await check()).body.user.google, true)
  assert.equal((await check()).body.stage, 'idle')
  const code = (await g.google('first', 'nativeLogin')).body.code,
    native = { 'X-Vyora-Native': '1', Origin: '' }
  assert.ok((await g.send('googleCode', { code }, '', native)).body.token)
  assert.equal((await g.send('googleCode', { code }, '', native)).status, 403)
  const other = await g.google('different-sub-same-email')
  assert.equal(other.body.stage, 'pending')
  await owner('reviewRequest', {
    id: (await owner('joinRequests')).body.requests[0].request_id,
    decision: 'decline',
  })
  assert.equal(
    (await g.send('membershipStatus', {}, other.cookie)).body.stage,
    'denied',
  )
})
test('reject forged, stale, reused, unverified, wrong issuer and audience credentials', async () => {
  const g = await gym(),
    nonce = (await g.send('googleStart')).body.nonce
  const finish = (credential: string) => g.send('googleFinish', { credential })
  for (const claims of [
    { aud: 'wrong' },
    { iss: 'wrong' },
    { email_verified: false },
    { exp: 1 },
  ])
    assert.equal((await finish(await g.sign(nonce, 'abc', claims))).status, 403)
  const token = await g.sign(nonce)
  assert.equal((await finish(token.slice(0, -9) + 'aaaaaaaaa')).status, 403)
  assert.equal((await finish(token)).status, 200)
  assert.equal((await finish(token)).status, 403)
  const nonce2 = (await g.send('googleStart')).body.nonce
  g.db.exec('UPDATE gym_google_challenges SET expires_at=1')
  assert.equal((await finish(await g.sign(nonce2))).status, 403)
})
