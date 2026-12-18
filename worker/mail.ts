import { sql, value, type Env, type Input } from './db'
import { requireThat, sha, utf } from './security'
type Pref = {
  state: string
  consented: number
  last_result: string
  resend_cipher: string | null
}
const validKey = (s: string) => /^re_[\w-]{12,150}$/.test(s)
async function destination(env: Env) {
  const q = sql(env)
  const owner = await q(
    "SELECT m.id,g.email FROM members m LEFT JOIN gym_google g ON m.id=g.member_id AND g.status='approved' WHERE m.role='owner' AND m.enabled=1",
  ).first<{ id: string; email: string }>()
  const address = (owner?.email || env.VYORA_OWNER_EMAIL || '')
    .trim()
    .toLowerCase()
  if (!owner || !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(address)) return
  const hash = await sha(address),
    id = owner.id
  const cryptoReady = /^[0-9a-f]{64}$/.test(env.VYORA_MAIL_ENCRYPTION_KEY || '')
  const cipher = async (text: string, open = false) => {
    const raw = Uint8Array.from(
      env.VYORA_MAIL_ENCRYPTION_KEY!.match(/../g)!,
      (b) => parseInt(b, 16),
    )
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [
      'encrypt',
      'decrypt',
    ])
    const data = open
      ? Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
      : utf(text)
    const iv = open
      ? data.slice(0, 12)
      : crypto.getRandomValues(new Uint8Array(12))
    const options = {
      name: 'AES-GCM',
      iv,
      additionalData: utf('vyora/resend/v1/' + id + '/' + hash),
    }
    if (open)
      return new TextDecoder().decode(
        await crypto.subtle.decrypt(options, key, data.slice(12)),
      )
    return btoa(
      String.fromCharCode(
        ...iv,
        ...new Uint8Array(await crypto.subtle.encrypt(options, key, data)),
      ),
    )
  }
  let pref = await q(
    'SELECT * FROM gym_mail_alerts WHERE owner_id=? AND address_hash=?',
    id,
    hash,
  ).first<Pref>()
  if (!pref && env.VYORA_INITIAL_RESEND && cryptoReady && owner.email) {
    try {
      const d = JSON.parse(env.VYORA_INITIAL_RESEND),
        age = Date.now() / 1000 - d.acceptedAt
      if (
        d.ownerId === id &&
        d.email === address &&
        validKey(d.key) &&
        age >= 0 &&
        age < 3600
      ) {
        await q(
          "INSERT OR IGNORE INTO gym_mail_alerts(owner_id,address_hash,consented,state,resend_cipher,last_result) VALUES(?,?,1,'on',?,'accepted')",
          id,
          hash,
          await cipher(d.key),
        ).run()
        pref = await q(
          'SELECT * FROM gym_mail_alerts WHERE owner_id=? AND address_hash=?',
          id,
          hash,
        ).first<Pref>()
      }
    } catch {
      /* Invalid optional settings must leave the queue available. */
    }
  }
  const managed = !!(env.RESEND_API_KEY && env.VYORA_MAIL_FROM)
  const provider = managed || pref?.resend_cipher ? 'Resend' : 'FormSubmit'
  async function send(ref: string, test = false, key?: string) {
    const subject = test ? 'Vyora email setup' : 'Vyora membership request'
    const message =
      (test
        ? 'Confirm alerts for your gym.'
        : 'A request is waiting for review.') +
      ' ' +
      env.VYORA_PUBLIC_URL +
      '/?review=members#settings'
    try {
      const secret =
        key ||
        (managed
          ? env.RESEND_API_KEY
          : pref?.resend_cipher
            ? await cipher(pref.resend_cipher, true)
            : undefined)
      const response = await fetch(
        secret
          ? 'https://api.resend.com/emails'
          : 'https://formsubmit.co/ajax/' +
              encodeURIComponent(address).replace('%40', '@'),
        {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(6500),
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(secret
              ? {
                  Authorization: 'Bearer ' + secret,
                  'Idempotency-Key': 'vyora-' + ref,
                }
              : {
                  Origin: env.VYORA_PUBLIC_URL,
                  Referer: env.VYORA_PUBLIC_URL + '/',
                }),
          },
          body: JSON.stringify(
            secret
              ? {
                  from: managed
                    ? env.VYORA_MAIL_FROM
                    : 'Vyora <onboarding@resend.dev>',
                  to: [address],
                  subject,
                  text: message,
                }
              : { _subject: subject, message, _url: env.VYORA_PUBLIC_URL },
          ),
        },
      )
      if (!response.ok) return 'failed'
      const body = (await response.json()) as {
        id?: string
        success?: string
        message?: string
      }
      if (!secret && /activation|activate|confirm/i.test(body.message || ''))
        return 'confirm'
      return (secret ? body.id : String(body.success) === 'true')
        ? 'accepted'
        : 'failed'
    } catch {
      return 'failed'
    }
  }
  return {
    address,
    id,
    hash,
    pref,
    provider,
    managed,
    send,
    cipher,
    cryptoReady,
  }
}
export async function alertOwner(env: Env, request: string, now: number) {
  const box = await destination(env)
  if (!box?.pref?.consented || box.pref.state !== 'on') return false
  const q = sql(env)
  const claim = await q(
    "UPDATE gym_google SET retry_at=?, alert_attempts=alert_attempts+1 WHERE request_id=? AND status='pending' AND notified=0 AND retry_at<=? AND alert_attempts<3 RETURNING request_id",
    now + 600,
    request,
    now,
  ).first()
  if (!claim) return false
  const result = await box.send(request)
  await env.DB.batch([
    q(
      'UPDATE gym_google SET notified=? WHERE request_id=?',
      Number(result === 'accepted'),
      request,
    ),
    q(
      'UPDATE gym_mail_alerts SET last_result=? WHERE owner_id=?',
      result,
      box.id,
    ),
  ])
  return result === 'accepted'
}
export async function inbox(
  env: Env,
  action: string,
  data: Input,
  now: number,
) {
  const box = await destination(env),
    q = sql(env)
  if (action === 'joinRequests') {
    const requests = (
      await q(
        "SELECT request_id,email,created_at,notified FROM gym_google WHERE status='pending' ORDER BY created_at LIMIT 100",
      ).all()
    ).results
    return {
      requests,
      inbox: box?.address || '',
      delivery: box ? box.pref?.state || 'off' : 'unavailable',
      configured: box?.pref?.state === 'on',
      provider: box?.provider,
      senderSetup: box?.cryptoReady && !box.managed,
      detail: box?.pref?.last_result || '',
    }
  }
  requireThat(
    box,
    'Verify the owner inbox with the deployment administrator first.',
    409,
  )
  const { id, address, hash, managed, cryptoReady } = box
  if (action === 'requestInbox') {
    requireThat(
      value(data, 'email').toLowerCase() === address,
      'Only the verified inbox is allowed.',
      403,
    )
    await q(
      'INSERT INTO gym_approval_inbox(owner_id,email) VALUES(?,?) ON CONFLICT(owner_id) DO UPDATE SET email=excluded.email',
      id,
      address,
    ).run()
    return { ok: true }
  }
  const op = data.operation
  if (op === 'off') {
    await q(
      "INSERT INTO gym_mail_alerts(owner_id,address_hash) VALUES(?,?) ON CONFLICT(owner_id) DO UPDATE SET state='off',consented=0,resend_cipher=NULL,last_result=NULL,last_action=?",
      id,
      hash,
      now,
    ).run()
    return { ok: true }
  }
  const key = op === 'connectResend' ? value(data, 'sendingKey') : ''
  if (op === 'connectResend')
    requireThat(
      !managed &&
        cryptoReady &&
        validKey(key) &&
        data.permission === 'resend-owner-alerts-v1',
      'Confirm the Resend sender and key.',
    )
  else if (op === 'test')
    requireThat(box.pref?.consented, 'Enable alerts first.')
  else
    requireThat(
      op === 'setup' &&
        data.permission ===
          (managed ? 'resend' : 'formsubmit') + '-owner-alerts-v1',
      'Confirm the provider disclosure.',
    )
  const changed = await q(
    'INSERT INTO gym_mail_alerts(owner_id,address_hash,last_action) VALUES(?,?,?) ON CONFLICT(owner_id) DO UPDATE SET last_action=excluded.last_action,address_hash=excluded.address_hash,resend_cipher=CASE WHEN address_hash=excluded.address_hash THEN resend_cipher END WHERE last_action<=? RETURNING owner_id',
    id,
    hash,
    now,
    now - 60,
  ).first()
  requireThat(changed, 'Wait one minute before retrying.', 429)
  const result = await box.send(crypto.randomUUID(), true, key || undefined)
  if (result === 'failed' && box.pref?.state === 'on') {
    await q(
      'UPDATE gym_mail_alerts SET last_result=? WHERE owner_id=? AND last_action=?',
      result,
      id,
      now,
    ).run()
  } else {
    await q(
      'UPDATE gym_mail_alerts SET consented=1,state=?,last_result=?,resend_cipher=? WHERE owner_id=? AND last_action=?',
      result === 'accepted' ? 'on' : result,
      result,
      key && result === 'accepted'
        ? await box.cipher(key)
        : box.pref?.resend_cipher || null,
      id,
      now,
    ).run()
  }
  return { ok: result === 'accepted', result }
}
