import { type ChildProcess, execFile, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'
import { afterAll, beforeAll, expect, it } from 'vitest'

/** What the installers put on a computer, tried here as far as a Linux machine without a service manager can. */

const run = promisify(execFile)
const root = path.resolve(import.meta.dirname, '../../..')
const dir = mkdtempSync(path.join(tmpdir(), 'mf-installer-'))
const proof = path.join(dir, 'printed.json')
const port = 20_000 + Math.floor(Math.random() * 20_000)
const server = `http://127.0.0.1:${port}`
const started: ChildProcess[] = []
const start = (args: string[]) => {
  const child = spawn(process.execPath, args, { cwd: root, stdio: 'ignore' })
  started.push(child)
  return child
}
const until = async (ready: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 100 && !(await ready()); i++) await wait(100)
}

beforeAll(async () => {
  start(['deploy/windows/bridge-smoke-server.ts', String(port), proof])
  await until(() =>
    fetch(server).then(
      () => true,
      () => false,
    ),
  )
})
afterAll(() => {
  for (const child of started) child.kill()
  rmSync(dir, { recursive: true, force: true })
})

it('installs from the assembled folder, connects, and the installed program prints', async () => {
  const out = path.join(dir, 'assembled')
  await run(
    process.execPath,
    ['deploy/windows/bridge-assemble.ts', '--out', out, '--version', 'test', '--no-runtimes'],
    { cwd: root },
  )
  const prefix = path.join(dir, 'computer')
  const install = (...more: string[]) =>
    run('bash', [path.join(out, 'install.sh'), '--prefix', prefix, '--no-service', ...more])

  await expect(install()).rejects.toMatchObject({ stderr: expect.stringContaining('--code') })
  await expect(install('--server', server, '--code', '00000000')).rejects.toMatchObject({
    stderr: expect.stringContaining('Not connected'),
  })
  await install('--server', server, '--code', '12345678')
  // A new version over the old one asks for nothing.
  await install()

  const app = path.join(prefix, 'opt/mubinflow-bridge')
  const data = path.join(prefix, 'var/lib/mubinflow-bridge')
  const unit = readFileSync(path.join(prefix, 'etc/systemd/system/mubinflow-bridge.service'), 'utf8')
  expect(unit).toContain(`${app}/src/main.ts --data ${data}`)
  expect(unit).toContain('WantedBy=multi-user.target')

  start([path.join(app, 'src/main.ts'), '--data', data])
  await until(() => existsSync(proof))
  expect(JSON.parse(readFileSync(proof, 'utf8'))).toMatchObject({ printed: true, result: { result: 'done' } })

  await install('--remove')
  expect(existsSync(app)).toBe(false)
  expect(existsSync(path.join(data, 'connection.json'))).toBe(true)
}, 60_000)
