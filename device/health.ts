import { registerPlugin } from '@capacitor/core'
import type { Data } from '../core/model'
import { native } from './api'
export type Status = {
  enabled: boolean
  available: boolean
  updatedAt: number
  background: boolean
  backgroundSupported: boolean
  canSteps?: boolean
  canEnergy?: boolean
  denied?: boolean
  needsInstall?: boolean
  error?: boolean
  days: Data['health']
}
type Method = 'status' | 'connect' | 'sync' | 'disconnect' | 'enableBackground'
const health =
  registerPlugin<Record<Method, () => Promise<Status>>>('VyoraHealth')
const tag = 'vyora.health.account'
export async function disconnect() {
  if (native) {
    localStorage.removeItem(tag)
    await health.disconnect()
  }
}
export async function readings(id: string, method: Method) {
  if (!native)
    throw Error('Health sync is only available in the installed mobile app.')
  if (localStorage.getItem(tag) !== id) {
    if (method === 'sync' || method === 'enableBackground')
      throw Error('Connect health access first.')
    await disconnect()
  }
  const s = await health[method]()
  if (method === 'connect' && s.enabled) localStorage.setItem(tag, id)
  if (method === 'disconnect') localStorage.removeItem(tag)
  if (method === 'sync' && localStorage.getItem(tag) !== id)
    throw Error('Account changed. Sync cancelled.')
  return s
}
