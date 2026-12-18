import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
const base = new URL(process.argv[2])
if (!['localhost', '127.0.0.1'].includes(base.hostname))
  assert.equal(base.protocol, 'https:')
function get(path, post = false) {
  const out = execFileSync(
    'curl',
    [
      '-sS',
      '--retry',
      '2',
      '--max-time',
      '25',
      '-i',
      '--suppress-connect-headers',
      '--fail',
      ...(post
        ? [
            '-H',
            'Content-Type: application/json',
            '-H',
            'X-Vyora-Client: 1',
            '-H',
            'Origin: ' + base.origin,
            '-d',
            '{}',
          ]
        : []),
      new URL(path, base).href,
    ],
    { maxBuffer: 5000000 },
  )
  const split = out.indexOf('\r\n\r\n')
  assert.ok(split > 0, 'Expected HTTP headers')
  const head = out.subarray(0, split).toString(),
    body = out.subarray(split + 4)
  assert.match(head, /^HTTP\/[.0-9]+ 200\b/)
  assert.ok(body.length, 'Empty response for ' + path)
  console.log(path, body.length, 'bytes')
  return { head, body }
}
const root = get('/')
assert.match(root.head, /content-security-policy:/i)
assert.match(get('/gym-owner').body.toString(), /vyora/)
const entry = root.body
  .toString()
  .match(/src="(\/_next\/static\/chunks\/app\/page-[^"]+.js)"/)[1]
get(entry)
get('/photos/planner.webp')
get('/login.webp')
get('/photos/positions/barbell-bench-press-end.webp')
assert.match(get('/sw.js').body.toString(), /notificationclick/)
assert.equal(
  JSON.parse(get('/manifest.webmanifest').body).display,
  'standalone',
)
const session = get('/api/gym/session', true)
assert.match(session.head, /no-store/i)
assert.equal(JSON.parse(session.body).user, null)
assert.equal(
  JSON.parse(get('/api/gym/membershipStatus', true).body).stage,
  'idle',
)
