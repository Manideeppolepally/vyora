import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { gym, setup, password } from './gym'
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
const button = (p: Page, name: string) =>
  p.getByRole('button', { name, exact: true })
const fill = (p: Page, label: string, value: string) =>
  p.getByLabel(label, { exact: true }).fill(value)
const labelInput = (p: Page, k: string) => p.locator('input[name="' + k + '"]')
const view = (p: Page, name: string) =>
  p.screenshot({ path: 'test-results/' + name + '.png', fullPage: true })
const clean = (p: Page) =>
  expect(
    p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
  ).resolves.toBe(true)
async function fixture(
  context: BrowserContext,
  server: Awaited<ReturnType<typeof gym>>,
) {
  await context.route('**/api/gym/*', async (route) => {
    const req = route.request(),
      res = await server.request(
        new Request(req.url(), {
          method: 'POST',
          headers: await req.allHeaders(),
          body: req.postData(),
        }),
      )
    await route.fulfill({
      status: res.status,
      headers: Object.fromEntries(res.headers),
      body: await res.text(),
    })
  })
  await context.route('https://accounts.google.com/gsi/client', (r) =>
    r.fulfill({
      contentType: 'application/javascript',
      body: `window.google={accounts:{id:{initialize(o){this.o=o},renderButton(el){let b=document.createElement('button');b.textContent='Continue with Google';b.onclick=async()=>this.o.callback({credential:await window.testCredential(this.o.nonce)});el.append(b)}}}}`,
    }),
  )
  await context.exposeFunction('testCredential', (nonce: string) =>
    server.sign(nonce),
  )
}
test('two contexts • signed identity, reload, approval, scheduled bench, recovery and portable restore', async ({
  browser,
}) => {
  const server = await gym(),
    o = await browser.newContext({ serviceWorkers: 'block' }),
    m = await browser.newContext({
      viewport: { width: 375, height: 812 },
      serviceWorkers: 'block',
    })
  await fixture(o, server)
  await fixture(m, server)
  const owner = await o.newPage(),
    p = await m.newPage(),
    errors: string[] = []
  for (const page of [owner, p])
    page.on('pageerror', (err) => errors.push(err.message))
  await owner.goto('/gym-owner')
  await labelInput(owner, 'code').fill(setup)
  await labelInput(owner, 'username').fill('owner')
  await labelInput(owner, 'password').fill(password)
  await button(owner, 'Create owner account').click()
  await owner.getByRole('link', { name: 'Members', exact: true }).click()
  await p.goto('/')
  await p.locator('.google button').click()
  await expect(
    p.getByText('Awaiting approval', { exact: false }).first(),
  ).toBeVisible()
  await p.reload()
  await expect(p.locator('h1')).toContainText('Awaiting approval')
  await button(owner, 'Refresh').click()
  await button(owner, 'Approve').click()
  await expect(p.locator('h1')).toContainText('Today', { timeout: 15000 })
  await expect(p.locator('#dawn')).toHaveCount(0)
  await clean(p)
  await view(p, 'today')
  await button(p, 'Plan workout').click()
  await fill(p, 'Workout name', 'Bench day')
  await button(p, 'Add exercise').click()
  await fill(p, 'Find exercise', 'bench')
  await button(p, 'Barbell Bench Press Chest').click()
  await expect(p.locator('figure img')).toHaveCount(2)
  await button(p, 'Close').last().click()
  await button(p, 'Add Barbell Bench Press').click()
  await button(p, 'Keep in draft').click()
  await button(p, 'Fill empty days with rest').click()
  await button(p, 'Save week').click()
  await button(p, 'Start workout').click()
  await expect(button(p, 'Finish')).toBeDisabled()
  for (const [i, w, r] of [
    [1, 60, 10],
    [2, 65, 8],
    [3, 70, 6],
  ]) {
    await fill(p, 'Weight ' + i, '' + w)
    await fill(p, 'Reps ' + i, '' + r)
    await button(p, 'Done ' + i).click()
  }
  await button(p, '+30s').click()
  await button(p, 'Pause').click()
  await expect(p.locator('.saving')).toHaveCount(0)
  await view(p, 'training')
  await clean(p)
  await p.reload()
  await button(p, 'Resume').click()
  await expect(p.getByLabel('Weight 3', { exact: true })).toHaveValue('70')
  await button(p, 'Skip rest').click()
  await button(p, 'Finish').click()
  await expect(p.getByRole('dialog')).toContainText('1,540 kg')
  await button(p, 'Save workout').click()
  await expect(p.locator('main')).toContainText('3 sets · 24 reps')
  await p.getByText('View progress').click()
  await expect(p.locator('figcaption')).toContainText('84')
  await view(p, 'progress')
  await clean(p)
  await p.goto('/#settings')
  const secret = randomBytes(16).toString('hex')
  await p.getByPlaceholder('12+ characters for protected backups').fill(secret)
  const downloaded = p.waitForEvent('download')
  await button(p, 'Export backup').click()
  const file = await (await downloaded).path()
  expect(readFileSync(file, 'utf8')).not.toContain('Bench day')
  p.on('dialog', (d) => d.accept())
  await button(p, 'Clear local data').click()
  await p.waitForLoadState()
  await expect(p.locator('h1')).toContainText('Profile')
  const choose = p.locator('input[accept=".json"]')
  await choose.setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('!'),
  })
  await button(p, 'Import backup').click()
  await expect(p.locator('main [role=alert]')).toContainText('Invalid backup')
  await p.getByPlaceholder('12+ characters for protected backups').fill(secret)
  await choose.setInputFiles(file)
  await button(p, 'Import backup').click()
  await expect(p.getByRole('dialog')).toContainText('1 workouts')
  await button(p, 'Confirm restore').click()
  await expect(p.getByText('Backup restored')).toBeVisible()
  await p.goto('/#history')
  await expect(p.locator('main')).toContainText('Bench day')
  await p.reload()
  await expect(p.locator('main')).toContainText('Bench day')
  owner.on('dialog', (d) => d.accept())
  await button(owner, 'Disable').click()
  await expect(button(owner, 'Enable')).toBeVisible()
  await p.reload()
  await expect(p.locator('h1')).toContainText('Log in')
  expect(errors).toEqual([])
  await o.close()
  await m.close()
})
test('Dawn, viewport sweep, service worker cache and offline login lock', async ({
  page: p,
  context,
}) => {
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('response', (r) => {
    if (r.status() >= 400 && r.request().resourceType() === 'image')
      errors.push(r.url())
  })
  await p.goto('/#today')
  await expect(p.locator('#dawn')).toHaveCount(1)
  await expect(p.locator('#dawn')).toHaveCount(0)
  for (const [width, height] of [
    [320, 640],
    [375, 812],
    [740, 370],
    [768, 1024],
    [1366, 850],
  ]) {
    await p.setViewportSize({ width, height })
    await clean(p)
    await view(p, 'login-' + width)
  }
  await p.evaluate(() => {
    document.documentElement.style.fontSize = '22px'
  })
  await clean(p)
  await labelInput(p, 'username').focus()
  await p.evaluate(() => {
    window.dispatchEvent(new Event('pagehide'))
  })
  await p.waitForTimeout(1100)
  await p.evaluate(() => {
    window.dispatchEvent(new Event('pageshow'))
  })
  await expect(p.locator('#dawn')).toHaveCount(0)
  await p.evaluate(() => {
    document.querySelector('input')?.blur()
    window.dispatchEvent(new Event('pagehide'))
  })
  await p.waitForTimeout(1100)
  await p.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await expect(p.locator('#dawn')).toHaveCount(1)
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  expect(
    await p.evaluate(async () => {
      const c = await caches.open(
        (await caches.keys()).find((s) => s.startsWith('vyora-shell-'))!,
      )
      return (await c.keys()).filter((k) => k.url.includes('/api/')).length
    }),
  ).toBe(0)
  await context.setOffline(true)
  await p.reload()
  await expect(p.locator('h1')).toContainText('Log in')
  await expect(p.locator('main [role=alert]')).toContainText('Cannot reach')
  expect(errors).toEqual([])
})
test('encrypted fallback, failed saves, stale tabs, account isolation and corrupt records', async ({
  browser,
}) => {
  const ctx = await browser.newContext({
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
    }),
    g = await gym()
  await fixture(ctx, g)
  const owner = await g.activate(),
    id = owner.body.user.id
  await g.send(
    'create',
    { account: id, username: 'other', password },
    owner.cookie,
  )
  const p = await ctx.newPage()
  await p.goto('/')
  await labelInput(p, 'username').fill('owner')
  await labelInput(p, 'password').fill(password)
  await button(p, 'Log in').click()
  await expect(p.locator('h1')).toContainText('Today')
  await p.goto('/#steps')
  await expect(p.locator('h1')).toContainText('Activity')
  const key = 'vyora.member.' + id
  await p.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
  await labelInput(p, 'steps').fill('4382')
  await button(p, 'Save readings').click()
  await expect(p.getByText('Activity saved')).toBeVisible()
  const fallback = await p.evaluate((k) => localStorage.getItem(k), key)
  expect(fallback).toContain('cipher')
  expect(fallback).not.toContain('"activity"')
  await p.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
  await labelInput(p, 'steps').fill('998')
  await button(p, 'Save readings').click()
  await expect(p.locator('.alert')).toContainText('Save failed')
  p.on('dialog', (d) => d.accept())
  await p.reload()
  await expect(labelInput(p, 'steps')).toHaveValue('4382')
  const second = await ctx.newPage()
  await second.goto('/#steps')
  await expect(labelInput(second, 'steps')).toHaveValue('4382')
  await labelInput(p, 'steps').fill('1001')
  await button(p, 'Save readings').click()
  await expect(p.getByText('Activity saved')).toBeVisible()
  expect(await p.evaluate((k) => localStorage.getItem(k), key)).toBeNull()
  await expect(second.locator('.alert')).toContainText('Another tab')
  await button(second, 'Retry save').click()
  await expect(second.locator('.alert')).toContainText('saved first')
  await second.close()
  await p.goto('/#settings')
  await button(p, 'Log out').click()
  await labelInput(p, 'username').fill('other')
  await labelInput(p, 'password').fill(password)
  await button(p, 'Log in').click()
  await expect(p.locator('h1')).toContainText('Today')
  await p.goto('/#steps')
  await expect(labelInput(p, 'steps')).toHaveValue('')
  await p.evaluate((k) => localStorage.setItem(k, '{broken'), key)
  await p.goto('/#settings')
  await button(p, 'Log out').click()
  await labelInput(p, 'username').fill('owner')
  await labelInput(p, 'password').fill(password)
  await button(p, 'Log in').click()
  await expect(p.locator('.alert')).toContainText('could not be read')
  expect(await p.evaluate((k) => localStorage.getItem(k), key)).toBe('{broken')
  await ctx.close()
})

test('move a protected backup to a second origin without sharing browser storage', async ({
  browser,
}) => {
  const original = await gym()
  await original.activate()
  const moved = await gym(original.db)
  moved.env.VYORA_PUBLIC_URL = 'http://127.0.0.1:8787'
  async function signIn(g: typeof original) {
    const ctx = await browser.newContext({
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
    })
    await fixture(ctx, g)
    const page = await ctx.newPage()
    await page.goto(g.env.VYORA_PUBLIC_URL + '/')
    await labelInput(page, 'username').fill('owner')
    await labelInput(page, 'password').fill(password)
    await button(page, 'Log in').click()
    await expect(page.locator('h1')).toContainText('Today')
    await page.goto(new URL('/#steps', page.url()).href)
    return page
  }
  const oldPage = await signIn(original)
  await oldPage.context().setOffline(true)
  await labelInput(oldPage, 'steps').fill('7812')
  await button(oldPage, 'Save readings').click()
  await expect(oldPage.getByText('Activity saved')).toBeVisible()
  await oldPage.context().setOffline(false)
  await oldPage.goto(new URL('/#settings', oldPage.url()).href)
  const secret = randomBytes(24).toString('hex')
  const pass = '12+ characters for protected backups'
  await oldPage.getByPlaceholder(pass).fill(secret)
  const download = oldPage.waitForEvent('download')
  await button(oldPage, 'Export backup').click()
  const path = await (await download).path()
  const next = await signIn(moved)
  await expect(labelInput(next, 'steps')).toHaveValue('')
  await next.goto(new URL('/#settings', next.url()).href)
  await next.getByPlaceholder(pass).fill(secret)
  await next.locator('input[accept=".json"]').setInputFiles(path)
  await button(next, 'Import backup').click()
  await button(next, 'Confirm restore').click()
  await expect(next.getByText('Backup restored')).toBeVisible()
  for (const page of [oldPage, next]) {
    await page.goto(new URL('/#steps', page.url()).href)
    await page.reload()
    await expect(labelInput(page, 'steps')).toHaveValue('7812')
    await page.context().close()
  }
})

test('open original AES-GCM envelopes and limit adoption of plaintext v1 to a consenting owner', async ({
  browser,
}) => {
  const g = await gym(),
    bootstrap = await g.activate()
  const owner = bootstrap.body.user
  await g.send(
    'create',
    { account: owner.id, username: 'legacy-member', password },
    bootstrap.cookie,
  )
  const member = (
    await g.send('login', { username: 'legacy-member', password })
  ).body.user
  const context = await browser.newContext({
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
  })
  await fixture(context, g)
  const p = await context.newPage()
  await p.goto('/')
  await labelInput(p, 'username').waitFor()
  // Independent v1 data, without defaults from the schema under test.
  const day = await p.evaluate(() => {
    const d = new Date()
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10)
  })
  const legacy = (steps: number) =>
    JSON.stringify({
      version: 1,
      prefs: {
        name: '',
        age: 0,
        height: 0,
        weight: 0,
        unit: 'kg',
        distance: 'km',
        steps: 10000,
        cal: 500,
        sunday: false,
        rest: 90,
        reminder: '',
      },
      draft: Array.from({ length: 7 }, () => ({
        name: '',
        rest: false,
        groups: [],
        ex: [],
        minutes: 0,
      })),
      plan: null,
      template: 'Week',
      saved: '',
      history: [],
      custom: [],
      library: [],
      live: null,
      read: '',
      activity: { [day]: { steps, label: '', other: 0 } },
    })
  const key = await crypto.subtle.importKey(
    'raw',
    Buffer.from(member.vault, 'hex'),
    'AES-GCM',
    false,
    ['encrypt'],
  )
  const iv = randomBytes(12)
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    Buffer.from(legacy(3412)),
  )
  const storageKey = 'vyora.member.' + member.id
  await p.evaluate(
    ([storageKey, box, raw]) => {
      localStorage.setItem(storageKey, box)
      localStorage.setItem('vyora.v1', raw)
    },
    [
      storageKey,
      JSON.stringify({
        iv: iv.toString('base64'),
        cipher: Buffer.from(cipher).toString('base64'),
      }),
      legacy(8912),
    ],
  )
  async function signIn(name: string) {
    await labelInput(p, 'username').fill(name)
    await labelInput(p, 'password').fill(password)
    await button(p, 'Log in').click()
    await expect(p.locator('h1')).toContainText('Today')
    await p.goto('/#steps')
  }
  await signIn('legacy-member')
  await expect(labelInput(p, 'steps')).toHaveValue('3412')
  expect(await p.evaluate(() => !!localStorage.getItem('vyora.v1'))).toBe(true)
  await labelInput(p, 'steps').fill('3413')
  await button(p, 'Save readings').click()
  await expect(p.getByText('Activity saved')).toBeVisible()
  expect(
    await p.evaluate((k) => localStorage.getItem(k), storageKey),
  ).toBeNull()
  await p.reload()
  await expect(labelInput(p, 'steps')).toHaveValue('3413')
  await p.goto('/#settings')
  await button(p, 'Log out').click()
  await labelInput(p, 'username').waitFor()
  let prompted = false
  p.on('dialog', (d) => {
    prompted = d.message().includes('legacy owner vault')
    return d.accept()
  })
  await signIn('owner')
  expect(prompted).toBe(true)
  await expect(labelInput(p, 'steps')).toHaveValue('8912')
  expect(await p.evaluate(() => localStorage.getItem('vyora.v1'))).toBeNull()
  await p.reload()
  await expect(labelInput(p, 'steps')).toHaveValue('8912')
  await context.close()
})
