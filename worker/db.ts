import type { D1Database, Fetcher } from '@cloudflare/workers-types'
export interface Env {
  DB: D1Database
  ASSETS?: Fetcher
  VYORA_PUBLIC_URL: string
  VYORA_GOOGLE_CLIENT_ID?: string
  VYORA_SETUP_DIGEST?: string
  VYORA_OWNER_EMAIL?: string
  VYORA_MAIL_FROM?: string
  RESEND_API_KEY?: string
  VYORA_MAIL_ENCRYPTION_KEY?: string
  VYORA_INITIAL_RESEND?: string
}
export type Member = {
  id: string
  username: string
  role: 'owner' | 'member'
  enabled: number
  name: string
  photo: string
  vault: string
  salt: string
  password_hash: string
  verifier: number
  google?: number
}
export const sql =
  (env: Env) =>
  (s: string, ...params: unknown[]) =>
    env.DB.prepare(s).bind(...params)
export type Input = Record<string, unknown>
export const value = (data: Input, k: string) =>
  typeof data[k] === 'string' ? data[k].trim() : ''
