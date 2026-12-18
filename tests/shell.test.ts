import test from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { readFileSync } from 'node:fs'
type ShellEvent = {
  waitUntil: (p: Promise<void>) => void
  notification?: { close: () => void }
}
test('update waits for activation, cleans stale Vyora caches only, and notification opens Today', async () => {
  const listeners = new Map<string, (e: ShellEvent) => void>()
  const keys = new Set([
    'other',
    'vyora-legacy',
    'vyora-shell-previous',
    'vyora-shell-current',
  ])
  let claimed = false,
    closed = false,
    url = ''
  const clients = {
    claim: () => {
      claimed = true
    },
    openWindow: (u: string) => {
      url = u
      return Promise.resolve()
    },
  }
  runInNewContext(readFileSync('scripts/sw.js', 'utf8'), {
    name: 'vyora-shell-current',
    clients,
    self: { clients, addEventListener: listeners.set.bind(listeners) },
    caches: { keys: () => [...keys], delete: (k: string) => keys.delete(k) },
  })
  let done = Promise.resolve()
  const waitUntil = (p: Promise<void>) => {
    done = p
  }
  assert.equal(claimed, false)
  listeners.get('activate')!({ waitUntil })
  await done
  assert.equal(claimed, true)
  assert.deepEqual([...keys], ['other', 'vyora-shell-current'])
  listeners.get('notificationclick')!({
    waitUntil,
    notification: {
      close: () => {
        closed = true
      },
    },
  })
  await done
  assert.equal(closed, true)
  assert.equal(url, '/#today')
})
