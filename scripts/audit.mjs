import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import sharp from 'sharp'
const rows = JSON.parse(readFileSync('core/catalog.json'))
assert.equal(new Set(rows.map((c) => c.id)).size, 72)
for (const { id, cues, labels } of rows) {
  assert.equal(labels.length, 2)
  assert.ok(cues.length)
  for (const f of [
    'exercises/' + id,
    'positions/' + id + '-start',
    'positions/' + id + '-end',
  ])
    await sharp('public/photos/' + f + '.webp').metadata()
}
assert.equal(readdirSync('public/photos/positions').length, 144)
const all = readdirSync('public', { recursive: true })
  .filter((p) => /\.(webp|svg|woff2|png)$/.test(p))
  .sort()
const csv = all.map((p) => {
  const b = readFileSync('public/' + p)
  return [p, b.length, createHash('sha256').update(b).digest('hex')].join(',')
})
writeFileSync('docs/assets.csv', 'path,bytes,sha256\n' + csv.join('\n') + '\n')
console.log('72 exercises, 144 positions, ' + all.length + ' media files')
