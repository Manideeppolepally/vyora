import { randomBytes, createHash } from 'node:crypto'
import { writeFileSync, mkdirSync, existsSync } from 'node:fs'
const code = process.env.VYORA_LOCAL_SETUP || randomBytes(32).toString('hex')
if (code.length < 32 || code.trim() !== code)
  throw Error('Use a random setup value of 32 characters or more')
mkdirSync('.local', { recursive: true, mode: 0o700 })
if (existsSync('.dev.vars'))
  throw Error('Already configured. See .local/owner-code')
writeFileSync('.local/owner-code', code, { mode: 0o600, flag: 'wx' })
writeFileSync(
  '.dev.vars',
  'VYORA_SETUP_DIGEST=' +
    createHash('sha256').update(code).digest('hex') +
    '\n',
  { mode: 0o600, flag: 'wx' },
)
console.log('Local setup credential saved privately in .local/owner-code')
