import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
const env = process.argv[2]
if (!['staging', 'production'].includes(env))
  throw Error('Specify deployment target')
const config = JSON.parse(readFileSync('wrangler.jsonc')).env[env]
const id = config.d1_databases[0].database_id
if (
  !/^[a-f0-9-]{36}$/.test(id) ||
  !config.vars.VYORA_PUBLIC_URL.startsWith('https://')
)
  throw Error('Configure target D1 ID and HTTPS origin')
const revision = execFileSync('git', ['rev-parse', 'HEAD'], {
  encoding: 'utf8',
}).trim()
const run = (...args) =>
  execFileSync('npx', ['--no-install', 'wrangler', ...args, '--env', env], {
    stdio: 'inherit',
  })
run('deploy', '--dry-run')
run('d1', 'migrations', 'apply', 'DB', '--remote')
run('deploy', '--strict', '--message', revision, '--keep-vars')
console.log('Checking', config.name, revision)
execFileSync('node', ['scripts/smoke.mjs', config.vars.VYORA_PUBLIC_URL], {
  stdio: 'inherit',
})
