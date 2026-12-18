import { Capacitor, CapacitorHttp } from '@capacitor/core'
import type { User } from '../core/model'
export const native = Capacitor.isNativePlatform()
export const host = process.env.NEXT_PUBLIC_GYM_ORIGIN || ''
let session = ''
export type Member = {
  id: string
  username: string
  name: string
  enabled: number
  google: boolean
}
export type Reply = {
  user?: User | null
  stage?: string
  token?: string
  activated?: boolean
  google?: boolean
  error?: string
  nonce?: string
  clientId?: string
  code?: string
  members?: Member[]
  requests?: {
    request_id: string
    email: string
    created_at: number
    notified: number
  }[]
  provider?: string
  delivery?: string
  inbox?: string
  detail?: string
  senderSetup?: boolean
  result?: string
}
export function lock() {
  session = ''
}
export async function post(
  action: string,
  data: Record<string, unknown> = {},
): Promise<Reply> {
  const path = '/api/gym/' + action,
    headers = { 'Content-Type': 'application/json', 'X-Vyora-Client': '1' }
  let body: Reply, status: number
  try {
    if (native) {
      if (!/^https:\/\/[\w.-]+$/.test(host)) throw Error('Server missing')
      const r = await CapacitorHttp.post({
        url: host + path,
        data,
        headers: {
          ...headers,
          'X-Vyora-Native': '1',
          'X-Vyora-Session': session,
        },
        connectTimeout: 10000,
        readTimeout: 20000,
        disableRedirects: true,
      })
      status = r.status
      body = r.data
    } else {
      const r = await fetch(path, {
        method: 'POST',
        headers,
        body: JSON.stringify(data),
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(25000),
      })
      status = r.status
      body = await r.json()
    }
  } catch {
    throw Error(
      native && !host
        ? 'This app needs a configured gym server.'
        : 'Cannot reach your gym. Check your connection and retry.',
    )
  }
  if (status === 401) window.dispatchEvent(new Event('locked'))
  if (body.error || (status !== 200 && status !== 201))
    throw Error(body.error || 'Gym unavailable. Please retry.')
  if (native && body.token) session = body.token
  return body
}
export function saveFile(
  name: string,
  content: string,
  type = 'application/json',
) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 15000)
}
