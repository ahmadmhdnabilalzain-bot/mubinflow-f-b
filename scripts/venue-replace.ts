/**
 * Rehearses a venue server that dies: a cloud and a venue server in containers, a sale, the venue's computer gone, a
 * new one put in its place, and selling again. Says how long each part took and takes the pictures of the guide.
 *
 *   node scripts/venue-replace.ts <image> en|ar [demo]
 *
 * "demo" rehearses with the demo restaurant and its weeks of history instead of a company made on the spot: the time
 * to copy everything to the new computer is then that of a real venue. It takes no pictures.
 *
 * Needs Docker and the ports 4300, 4310 and 4311. Pictures: docs/guides/img/replace-<step>-<language>.png
 */

import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  catalogApi,
  type Endpoint,
  identityApi,
  orderingApi,
  paymentsApi,
  type ResponseOf,
} from '@mubinflow/contracts'
import { chromium, type Page } from '@playwright/test'

const [image = 'mubinflow:test', lang = 'en', size] = process.argv.slice(2)
const big = size === 'demo'
const repository = path.resolve(import.meta.dirname, '..')
const pictures = path.join(repository, 'docs/guides/img')
const work = mkdtempSync(path.join(tmpdir(), 'mf-replace-'))
const say = (text: string) => process.stdout.write(`${text}\n`)
const words = (area: string, key: string): string =>
  JSON.parse(
    readFileSync(path.join(repository, `apps/web/src/shared/i18n/locales/${area}/${lang}.json`), 'utf8'),
  )[key]

const gateway = execFileSync('docker', [
  'network',
  'inspect',
  'bridge',
  '-f',
  '{{(index .IPAM.Config 0).Gateway}}',
])
  .toString()
  .trim()
const CLOUD = `http://${gateway}:4300`
const VENUE = 'http://localhost:4310'

const machines = new Map<string, string>()
function compose(machine: string, ...args: string[]): string {
  const folder = machines.get(machine) as string
  return execFileSync('docker', ['compose', ...args], {
    cwd: folder,
    env: { ...process.env, MF_PROJECT: `mfreplace-${machine}`, MF_HTTPS_PORT: '4311' },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).toString()
}
function install(machine: string, ...args: string[]): void {
  const folder = path.join(work, machine)
  cpSync(path.join(repository, 'deploy'), folder, { recursive: true })
  machines.set(machine, folder)
  execFileSync('./install.sh', ['--image', image, ...args], {
    cwd: folder,
    env: { ...process.env, MF_PROJECT: `mfreplace-${machine}`, MF_HTTPS_PORT: '4311' },
    stdio: 'pipe',
  })
}
const remove = (machine: string) => {
  if (machines.has(machine)) compose(machine, '--profile', 'https-venue', 'down', '-v')
}

/** One signed-in person, talking to one server. */
function person(base: string) {
  let cookie = ''
  let branch = ''
  const call = async <E extends Endpoint>(
    endpoint: E,
    body?: unknown,
    params: Record<string, string> = {},
  ) => {
    const address = endpoint.path.replace(/:(\w+)/g, (_, name: string) => params[name] ?? '')
    const query = new URLSearchParams(
      Object.entries(params).filter(([name]) => !endpoint.path.includes(`:${name}`)),
    )
    const response = await fetch(`${base}/api${address}?${query}`, {
      method: endpoint.method,
      headers: {
        cookie,
        ...(branch ? { 'x-branch-id': branch } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? null : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok)
      throw new Error(`${endpoint.method} ${address}: ${response.status} ${await response.text()}`)
    const set = response.headers.getSetCookie()
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ')
    return (await response.json()) as ResponseOf<E>
  }
  return { call, in: (id: string) => (branch = id) }
}

const email = big ? 'demo@example.com' : 'owner@example.com'
const password = big ? 'demo password' : 'correct horse battery'

/** Opens the cloud or a venue in the chosen language, already signed in where asked. */
async function screen(base: string, signedIn: boolean): Promise<Page> {
  const context = await browser.newContext({
    baseURL: base,
    viewport: { width: 1024, height: 640 },
    deviceScaleFactor: 1,
    locale: 'en-AE',
    timezoneId: 'Asia/Dubai',
  })
  await context.addInitScript(
    ([l]) => {
      localStorage.setItem('mf.lang', l as string)
      localStorage.setItem('mf.help', 'off')
    },
    [lang],
  )
  if (signedIn) await context.request.post(`${base}/api/identity/login`, { data: { email, password } })
  return context.newPage()
}
const picture = async (page: Page, step: string) => {
  if (big) return
  await page.waitForTimeout(600)
  await page.screenshot({ path: path.join(pictures, `replace-${step}-${lang}.png`) })
}
const button = (page: Page, area: string, key: string) =>
  page.getByRole('button', { name: words(area, key), exact: true })

/** Settings, Venue servers: asks for a code for a new computer and returns it. */
async function codeFor(cloud: Page, shot?: string): Promise<string> {
  await cloud.goto('/settings/servers')
  await button(cloud, 'sync', 'servers.connect').click()
  await cloud.getByLabel(words('sync', 'connect_venue.name')).fill('Office PC')
  await button(cloud, 'sync', 'connect_venue.get_code').click()
  const code = cloud.getByText(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/)
  await code.waitFor()
  const text = (await code.innerText()).trim()
  if (shot) await picture(cloud, shot)
  return text
}

/** On the new computer's screen: the cloud's address and the code, then until it holds everything. */
async function connect(venue: Page, code: string, shot: boolean): Promise<void> {
  await venue.goto('/')
  await venue.getByLabel(words('sync', 'connect.address')).fill(CLOUD)
  await venue.getByLabel(words('sync', 'connect.code')).fill(code)
  if (shot) await picture(venue, '4-type-code')
  await button(venue, 'sync', 'connect.submit').click()
  await venue.getByRole('heading', { name: words('sync', 'ready.title') }).waitFor({ timeout: 180_000 })
  if (shot) await picture(venue, '5-ready')
}

async function sell(till: ReturnType<typeof person>, itemId: string): Promise<void> {
  await till.call(paymentsApi.openShift, { drawer: 'Till', floatFils: 0 }).catch(() => undefined)
  const order = await till.call(orderingApi.openOrder, { channel: 'counter' })
  const full = await till.call(
    orderingApi.addLines,
    { lines: [{ menuItemId: itemId, qty: 1_000 }], send: true },
    { id: order.id },
  )
  await till.call(
    paymentsApi.pay,
    { paymentId: randomUUID(), method: 'cash', amountFils: full.openFils, tenderedFils: full.openFils },
    { id: full.checks[0]?.id ?? '' },
  )
}

const invoicesIn = (machine: string) =>
  compose(
    machine,
    'exec',
    '-T',
    'db',
    'psql',
    '-qtAU',
    'mubinflow',
    'mubinflow',
    '-c',
    'select number from tax.invoice order by issued_at',
  )
    .trim()
    .split('\n')
    .filter(Boolean)

async function waitFor(what: string, done: () => boolean | Promise<boolean>): Promise<void> {
  for (let i = 0; i < 180; i += 1) {
    if (await done()) return
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
  throw new Error(`Still waiting for ${what}`)
}

/** A company with one dish, made through the same requests its screens send. */
async function makeCompany(owner: ReturnType<typeof person>): Promise<void> {
  await owner.call(identityApi.signUp, {
    companyName: 'Palm Kitchen',
    ownerName: 'Huda',
    email,
    password,
    language: lang,
    branch: { name: 'Marina', emirate: 'DXB', venueTypes: ['restaurant'] },
  })
  const me = await owner.call(identityApi.me)
  owner.in(me.branches[0]?.id ?? '')
  const brandId = me.brands[0]?.id ?? ''
  const menu = await owner.call(catalogApi.createMenu, {
    brandId,
    name: 'Menu',
    nameAr: 'القائمة',
    channels: [],
    branchIds: null,
    schedule: null,
  })
  const section = await owner.call(catalogApi.createSection, { name: 'All', nameAr: 'الكل' }, { id: menu.id })
  await owner.call(catalogApi.createItem, {
    brandId,
    name: 'Tea',
    nameAr: 'شاي',
    description: '',
    descriptionAr: '',
    type: 'food',
    soldBy: 'portion',
    priceFils: 1_000,
    vatCategory: 'S',
    prepArea: 'kitchen',
    picture: null,
    allergens: [],
    allergensConfirmed: true,
    diets: [],
    tags: [],
    containsAlcohol: false,
    containsPork: false,
    minAge: null,
    calories: null,
    prepMinutes: null,
    barcode: null,
    sku: null,
    notInBranches: [],
    groupIds: [],
    comboSteps: [],
    sectionId: section.id,
  })
  await owner.call(catalogApi.publishMenu, undefined, { id: menu.id })
}

const times: [string, number][] = []
async function timed<T>(what: string, work: () => Promise<T> | T): Promise<T> {
  const from = Date.now()
  const result = await work()
  times.push([what, Math.round((Date.now() - from) / 100) / 10])
  say(`${what}: ${times.at(-1)?.[1]} s`)
  return result
}

mkdirSync(pictures, { recursive: true })
const browser = await chromium.launch()
try {
  say('A cloud, a company, and its venue server that sells')
  install('cloud', '--address', CLOUD, '--port', '4300')
  const env = path.join(machines.get('cloud') as string, '.env')
  writeFileSync(env, readFileSync(env, 'utf8').replace('MF_NODE_KIND=venue', 'MF_NODE_KIND=cloud'))
  compose('cloud', 'up', '-d')
  await waitFor('the cloud', () =>
    fetch(`${CLOUD}/api/ready`).then(
      (r) => r.ok,
      () => false,
    ),
  )

  const owner = person(CLOUD)
  if (big) {
    say('Playing the demo restaurant’s weeks of trading (some minutes)')
    compose(
      'cloud',
      'run',
      '--rm',
      '-T',
      // The demo uses the practice card machine, which a live system refuses. Only this throwaway run is not live.
      '-e',
      'NODE_ENV=development',
      '-v',
      'mfreplace-cloud_files:/data',
      'migrate',
      'node',
      'apps/api/src/cli.ts',
      'seed',
    )
    await owner.call(identityApi.login, { email, password })
  } else {
    await makeCompany(owner)
  }
  const me = await owner.call(identityApi.me)
  const branchId = me.branches[0]?.id ?? ''
  owner.in(branchId)

  const cloud = await screen(CLOUD, true)
  install('old', '--cloud', CLOUD, '--port', '4310', '--address', VENUE)
  const old = await screen(VENUE, false)
  await connect(old, await codeFor(cloud), false)
  const till = person(VENUE)
  await till.call(identityApi.login, { email, password })
  till.in(branchId)
  // A dish that one tap sells: no question of size, and no ID to check.
  let dish = ''
  await waitFor('the menu at the venue', async () => {
    const sellable = await till
      .call(catalogApi.sellableMenu, undefined, { channel: 'counter' })
      .catch(() => null)
    const plain = sellable?.items.find(
      (i) =>
        i.soldBy === 'portion' &&
        i.groups.length === 0 &&
        !i.containsAlcohol &&
        !i.soldOut &&
        i.priceFils > 0,
    )
    dish = plain?.id ?? ''
    return dish !== ''
  })
  const before = invoicesIn('cloud').length
  for (let i = 0; i < 5; i += 1) await sell(till, dish)
  await waitFor('the sales in the cloud', () => invoicesIn('cloud').length === before + 5)
  say(`Sold 5 at the venue; the cloud has all of them, ${before + 5} invoices in all`)

  say('The computer dies')
  remove('old')
  const dead = Date.now()
  await cloud.goto('/settings/servers')
  await cloud.getByText(words('sync', 'state.offline'), { exact: true }).waitFor({ timeout: 120_000 })
  await picture(cloud, '1-not-connected')

  await timed('install on the new computer', () => install('new', '--port', '4310', '--address', VENUE))
  await timed('take the branch back in the cloud', async () => {
    await cloud.goto('/settings/servers')
    await button(cloud, 'sync', 'servers.to_cloud').click()
    await cloud.getByLabel(words('sync', 'take_back.lost')).check()
    await picture(cloud, '2-computer-lost')
    await cloud
      .getByRole('dialog')
      .getByRole('button', { name: words('sync', 'servers.to_cloud'), exact: true })
      .click()
    await cloud.getByText(words('sync', 'state.cloud'), { exact: true }).waitFor({ timeout: 60_000 })
  })
  const fresh = await screen(VENUE, false)
  await timed('connect it and copy everything', async () =>
    connect(fresh, await codeFor(cloud, '3-new-code'), true),
  )
  await timed('sign in and sell', async () => {
    const again = person(VENUE)
    await again.call(identityApi.login, { email, password })
    again.in(branchId)
    await sell(again, dish)
  })
  const after = (Date.now() - dead) / 1_000

  const signed = await screen(VENUE, true)
  await signed.goto('/settings/devices')
  await button(signed, 'identity', 'devices.add').click()
  await signed.getByLabel(words('identity', 'devices.name')).fill('Front till')
  await button(signed, 'common', 'next').click()
  await signed.getByTestId('pairing-code').waitFor()
  await picture(signed, '6-screens')

  const numbers = invoicesIn('new')
  await waitFor('the new sale in the cloud', () => invoicesIn('cloud').length === before + 6)
  if (new Set(numbers).size !== numbers.length || (!big && numbers.length !== 6)) {
    throw new Error(`Invoices: ${numbers.slice(-8).join(', ')} (${numbers.length})`)
  }
  say(`The new computer holds ${numbers.length} invoices, among them its own: ${numbers.at(-1)}`)
  say(
    `From the computer gone to a sale on the new one: ${Math.round(after)} s (the script's hands, not a person's)`,
  )
} finally {
  await browser.close()
  for (const machine of ['new', 'old', 'cloud']) {
    try {
      remove(machine)
    } catch {}
  }
}
