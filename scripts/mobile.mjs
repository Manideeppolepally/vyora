import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const cfg = JSON.parse(readFileSync('wrangler.jsonc'))
const origin =
  process.env.NEXT_PUBLIC_GYM_ORIGIN || cfg.env.production.vars.VYORA_PUBLIC_URL
if (!/^https:\/\/[\w.-]+$/.test(origin))
  throw Error('Set the gym HTTPS origin before packaging')
execFileSync('npm', ['run', 'build'], {
  env: { ...process.env, NEXT_PUBLIC_GYM_ORIGIN: origin },
  stdio: 'inherit',
})
execFileSync('npx', ['--no-install', 'cap', 'sync'], { stdio: 'inherit' })
