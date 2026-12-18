import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
for (const task of [
  ...(existsSync('.dev.vars') ? [] : ['setup']),
  'migrate',
  'build',
  'preview',
])
  execFileSync('npm', ['run', task], { stdio: 'inherit' })
