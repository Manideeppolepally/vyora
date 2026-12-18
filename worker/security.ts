import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
export const random = () =>
  BufferlessHex(crypto.getRandomValues(new Uint8Array(32)))
function BufferlessHex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
export const utf = (s: string) => new TextEncoder().encode(s)
export const sha = async (s: string) =>
  BufferlessHex(new Uint8Array(await crypto.subtle.digest('SHA-256', utf(s))))
export function same(a: string, b?: string | null) {
  if (a.length !== 64 || b?.length !== 64) return false
  let diff = 0
  for (let i = 0; i < 64; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
export async function verifier(password: string, salt: string, version = 2) {
  let bytes = utf(password)
  for (let round = 0; round < 6; round++) {
    const key = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, [
      'deriveBits',
    ])
    bytes = new Uint8Array(
      await crypto.subtle.deriveBits(
        {
          name: 'PBKDF2',
          hash: 'SHA-256',
          iterations: 100000,
          salt: utf((version === 1 ? '' : 'vyora2:') + salt + '.' + round),
        },
        key,
        256,
      ),
    )
  }
  return BufferlessHex(bytes)
}
export class Problem extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message)
  }
}
export function requireThat(
  test: unknown,
  msg = 'Check your details.',
  status = 400,
): asserts test {
  if (!test) throw new Problem(msg, status)
}
export function photoOK(s: string) {
  if (!s) return true
  if (
    !/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(s) ||
    s.length > 180000
  )
    return false
  try {
    const b = atob(s.slice(23)),
      word = (i: number) => b.charCodeAt(i) * 256 + b.charCodeAt(i + 1)
    if (word(0) !== 65496 || word(b.length - 2) !== 65497) return false
    for (let i = 2; i + 10 < b.length;) {
      const marker = word(i),
        len = word(i + 2)
      if (marker < 65280 || len < 2 || i + len + 2 > b.length) return false
      if (marker === 65472 || marker === 65474)
        return word(i + 5) === 320 && word(i + 7) === 320
      i += len + 2
    }
  } catch {
    return false
  }
  return false
}
export const googleKeys = createRemoteJWKSet(
  new URL('https://www.googleapis.com/oauth2/v3/certs'),
  { timeoutDuration: 6000 },
)
export async function identity(
  token: string,
  audience: string,
  keys: JWTVerifyGetKey,
) {
  requireThat(token.length < 12000, 'Invalid credential.', 403)
  try {
    const { payload: p } = await jwtVerify(token, keys, {
      algorithms: ['RS256'],
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience,
      requiredClaims: ['sub', 'iat', 'exp', 'nonce', 'email'],
      maxTokenAge: '10m',
    })
    requireThat(
      p.email_verified === true &&
        typeof p.email === 'string' &&
        /^[^\s<>@,;]+@[^\s<>@,;]+$/.test(p.email) &&
        p.email.length <= 254 &&
        typeof p.nonce === 'string' &&
        p.sub &&
        p.sub.length <= 255 &&
        p.aud === audience &&
        (!p.azp || p.azp === audience),
      'Use a verified Google identity.',
      403,
    )
    return { email: p.email, sub: p.sub, nonce: p.nonce }
  } catch (e) {
    if (e instanceof Problem) throw e
    if (
      e instanceof TypeError ||
      (e instanceof Error && ['JWKSTimeout', 'JOSEError'].includes(e.name))
    )
      throw new Problem('Google keys unavailable. Try again later.', 503)
    throw new Problem('Google sign-in could not be verified. Try again.', 403)
  }
}
