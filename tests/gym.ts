import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { randomBytes } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } from 'jose'
import type { Env } from '../worker/db'
import { api } from '../worker/index'
import { sha } from '../worker/security'
export const setup = randomBytes(32).toString('hex'),
  password = randomBytes(20).toString('hex')
export const origin = 'http://localhost:8787'
export function database(legacy = false) {
  const db = new DatabaseSync(':memory:')
  for (const f of readdirSync('drizzle').sort())
    if (!legacy || f < '0004') db.exec(readFileSync('drizzle/' + f, 'utf8'))
  return db
}
export async function gym(db = database()) {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const client = '123-test.apps.googleusercontent.com'
  const keys = createLocalJWKSet({
    keys: [{ ...(await exportJWK(publicKey)), kid: 'a', alg: 'RS256' }],
  })
  const env: Env = {
    VYORA_SETUP_DIGEST: await sha(setup),
    VYORA_PUBLIC_URL: origin,
    VYORA_GOOGLE_CLIENT_ID: client,
    DB: {
      prepare(sql: string) {
        const statement = db.prepare(sql)
        let args: SQLInputValue[] = []
        return {
          bind(...values: SQLInputValue[]) {
            args = values
            return this
          },
          first: () => statement.get(...args),
          run: () => ({ meta: statement.run(...args) }),
          all: () => ({ results: statement.all(...args) }),
        }
      },
      batch(list: { run: () => unknown }[]) {
        db.exec('BEGIN')
        try {
          const rows = list.map((i) => i.run())
          db.exec('COMMIT')
          return rows
        } catch (e) {
          db.exec('ROLLBACK')
          throw e
        }
      },
    } as unknown as Env['DB'],
  }
  const sign = (
    nonce: string,
    sub = 'test-one',
    override: Record<string, unknown> = {},
  ) =>
    new SignJWT({
      nonce,
      email: 'fixture@example.invalid',
      email_verified: true,
      aud: client,
      sub,
      iss: 'https://accounts.google.com',
      exp: Math.floor(Date.now() / 1000) + 500,
      ...override,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'a' })
      .setIssuedAt()
      .sign(privateKey)
  const request = (req: Request) => api(req, env, keys)
  async function send(
    action: string,
    data: object = {},
    cookie = '',
    extra: Record<string, string> = {},
  ) {
    const res = await request(
      new Request(origin + '/api/gym/' + action, {
        method: 'POST',
        headers: {
          Origin: origin,
          ...(cookie ? { Cookie: cookie } : {}),
          'X-Vyora-Client': '1',
          'Content-Type': 'application/json',
          ...extra,
        },
        body: JSON.stringify(data),
      }),
    )
    return {
      status: res.status,
      cookie: res.headers.get('Set-Cookie')?.split(';')[0] || '',
      headers: res.headers,
      body: await res.json(),
    }
  }
  const activate = () =>
    send('activate', { code: setup, username: 'owner', password })
  const google = async (sub: string, intent = 'continue') => {
    const { nonce } = (await send('googleStart', { intent })).body
    return send('googleFinish', { credential: await sign(nonce, sub) })
  }
  return { db, env, request, send, activate, sign, google }
}
