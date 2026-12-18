import { get, set, del } from 'idb-keyval'
import { z } from 'zod'
import { type Data, type User, initial, upgrade, schema } from '../core/model'
const encode = (s: string) => new TextEncoder().encode(s)
function b64(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 8192)
    s += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(s)
}
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
const envelope = z.object({
  iv: z.string().length(16),
  cipher: z.string().min(24),
  rev: z.number().int().positive().optional(),
})
type Box = z.infer<typeof envelope>
async function keyFor(hex: string) {
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw Error('Invalid account key')
  return crypto.subtle.importKey(
    'raw',
    Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16)),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  )
}
async function seal(data: Data, key: CryptoKey, aad: string, rev: number) {
  const iv = random(12)
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encode(aad + ':' + rev) },
    key,
    encode(JSON.stringify(schema.parse(data))),
  )
  return { iv: b64(iv), cipher: b64(new Uint8Array(cipher)), rev }
}
async function open(box: Box, key: CryptoKey, aad: string) {
  const data = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: bytes(box.iv),
      // Legacy vaults omitted AAD. Some Web Crypto implementations reject
      // an explicitly undefined BufferSource before attempting decryption.
      ...(box.rev ? { additionalData: encode(aad + ':' + box.rev) } : {}),
    },
    key,
    bytes(box.cipher),
  )
  return upgrade(JSON.parse(new TextDecoder().decode(data)))
}
const localRead = (id: string) => {
  const raw = localStorage.getItem(id)
  return raw === null ? undefined : JSON.parse(raw)
}
async function read(id: string) {
  const backup = localRead(id)
  let stored: unknown
  try {
    stored = await get(id)
  } catch {
    if (backup === undefined)
      throw Error('IndexedDB is unavailable. Unlock storage and retry.')
  }
  if (stored === undefined && backup === undefined) return undefined
  const a = backup !== undefined ? envelope.parse(backup) : undefined,
    b = stored !== undefined ? envelope.parse(stored) : undefined
  return a && (!b || (a.rev || 0) >= (b.rev || 0)) ? a : b
}
export class Vault {
  readonly id: string
  private rev = 0
  private current?: string
  private key: Promise<CryptoKey> | null
  private queue: Promise<void> = Promise.resolve()
  constructor(user: User) {
    this.id = 'vyora.member.' + user.id
    this.key = keyFor(user.vault)
  }
  async load(owner: boolean) {
    const box = await read(this.id)
    if (box) {
      const data = await open(box, await this.key!, this.id)
      this.rev = box.rev || 0
      this.current = box.iv
      return data
    }
    if (owner) {
      const legacy = localRead('vyora.v1') ?? (await get('vyora.v1'))
      if (legacy !== undefined) {
        const data = upgrade(legacy)
        if (
          !confirm(
            'A legacy owner vault was found. Import it only if these workouts are yours. Cancel to leave it untouched.',
          )
        )
          throw Error('Migration paused')
        await this.save(data)
        await del('vyora.v1')
        localStorage.removeItem('vyora.v1')
        return data
      }
    }
    return initial()
  }
  save(data: Data) {
    const write = async () => {
      if (!this.key) throw Error('Locked')
      const key = await this.key,
        old = await read(this.id)
      if (old?.iv !== this.current)
        throw Error(
          'Another tab saved first. Export your edits before reloading.',
        )
      const next = await seal(data, key, this.id, this.rev + 1)
      await open(next, key, this.id)
      if (!this.key) throw Error('Locked')
      try {
        await set(this.id, next)
      } catch {
        localStorage.setItem(this.id, JSON.stringify(next))
        if (localRead(this.id).iv !== next.iv)
          throw Error('Storage verification failed')
      }
      const check = await read(this.id)
      if (check?.iv !== next.iv) throw Error('Could not verify the saved copy.')
      await open(check, key, this.id)
      this.rev = next.rev
      this.current = next.iv
      try {
        if ((await get<Box>(this.id))?.iv === next.iv)
          localStorage.removeItem(this.id)
      } catch {
        /* keep fallback */
      }
    }
    const next = this.queue.then(async () => {
      if (navigator.locks) await navigator.locks.request(this.id, write)
      else await write()
    })
    this.queue = next.catch(() => {})
    return next
  }
  close() {
    this.key = null
  }
}
async function portableKey(pass: string, salt: string) {
  if (pass.length < 12)
    throw Error('Choose a recovery secret of at least 12 characters.')
  const key = await crypto.subtle.importKey(
    'raw',
    encode(pass),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt: bytes(salt) },
    key,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
export function portable(d: Data) {
  return { ...d, health: {}, updated: 0, notify: false }
}
export async function backup(d: Data, id: string, pass: string) {
  const salt = b64(random(16)),
    key = await portableKey(pass, salt)
  const box = await seal(portable(d), key, 'backup:' + id, 1)
  const json = JSON.stringify({ format: 'vyora-2', account: id, salt, ...box })
  await restore(json, id, pass)
  return json
}
export async function restore(json: string, id: string, pass: string) {
  const raw = JSON.parse(json)
  if (raw.version === 1) return { data: portable(upgrade(raw)), legacy: true }
  if (raw.format !== 'vyora-2' || raw.account !== id)
    throw Error('This backup belongs to another account or is unsupported.')
  const box = envelope
    .extend({ rev: z.literal(1), salt: z.string().length(24) })
    .parse(raw)
  const data = await open(
    box,
    await portableKey(pass, box.salt),
    'backup:' + id,
  )
  return { data: portable(data), legacy: false }
}
