import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
const read = (p) => readFileSync('out/' + p)
const files = readdirSync('out', { recursive: true }).filter(
  (p) => /\.(js|css|woff2|svg|png|webp|webmanifest)$/.test(p) && p !== 'sw.js',
)
const html = read('index.html').toString()
// Next includes empty external script tags as well as inline bootstrap payloads.
const inline = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)]
  .map((m) => m[1])
  .filter(Boolean)
  .map(
    (s) => "'sha256-" + createHash('sha256').update(s).digest('base64') + "'",
  )
const policy =
  "default-src 'self'; script-src 'self' " +
  [...new Set(inline)].join(' ') +
  " https://accounts.google.com/gsi/client; connect-src 'self' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; img-src 'self' data: blob: https://*.googleusercontent.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
if (policy.length > 1900) throw Error('CSP too long')
writeFileSync(
  'out/_headers',
  `/*
  Content-Security-Policy: ${policy}
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: DENY
  Cross-Origin-Opener-Policy: same-origin-allow-popups
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  X-Robots-Tag: noindex
/sw.js
  Cache-Control: no-cache
/_next/static/*
  Cache-Control: public,max-age=31536000,immutable
`,
)
const source = readFileSync('scripts/sw.js', 'utf8')
const hash = createHash('sha256').update(html).update(source)
for (const path of files) hash.update(path).update(read(path))
const version = hash.digest('hex').slice(0, 16)
writeFileSync(
  'out/sw.js',
  "const name='vyora-shell-" +
    version +
    "',allowed=" +
    JSON.stringify(['/', ...files.map((p) => '/' + p)]) +
    ';\n' +
    source,
)
console.log(
  'App shell',
  version,
  files.length,
  'eligible assets,',
  inline.length,
  'inline scripts',
)
