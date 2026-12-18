import { execFile } from 'node:child_process'
import { readFile, readdir } from 'node:fs/promises'
import { promisify } from 'node:util'

const base = new URL(process.argv[2])
if (
  base.protocol !== 'https:' ||
  base.pathname !== '/' ||
  base.username ||
  base.password
)
  throw Error('Supply the clean HTTPS origin')
const curl = promisify(execFile)
const todo = (await readdir('out', { recursive: true }))
  .filter((p) => /\.(js|css|woff2|webmanifest|webp|svg|png)$/.test(p))
  .concat('index.html')
const count = todo.length
const failures = []
let bytes = 0
async function compare() {
  while (todo.length) {
    const file = todo.pop()
    const url = new URL(file === 'index.html' ? '/' : '/' + file, base)
    try {
      const disk = await readFile('out/' + file)
      const { stdout } = await curl(
        'curl',
        ['--compressed', '-fsS', '--max-time', '30', '--retry', '2', url.href],
        { encoding: 'buffer', maxBuffer: 5000000 },
      )
      if (!stdout.equals(disk)) throw Error('Asset differs')
      bytes += disk.length
    } catch {
      failures.push(file)
    }
  }
}
await Promise.all(Array.from({ length: 4 }, compare))
console.log(
  base.origin,
  count - failures.length,
  'of',
  count,
  'verified byte-for-byte,',
  bytes,
  'bytes',
)
if (failures.length) {
  console.error('Unverified paths', failures)
  process.exitCode = 1
}
