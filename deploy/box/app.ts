/** The app of one release: preparing its database, running it, and asking whether it answers. */
import { type ChildProcess, spawn } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import path from 'node:path'
import { must, run } from './database.ts'
import { appEnvironment, folders, type Settings } from './settings.ts'

/** Each release brings its own Node where it has to, as on Windows. */
export function nodeOf(release: string): string {
  const own = path.join(release, 'node', process.platform === 'win32' ? 'node.exe' : 'bin/node')
  return existsSync(own) ? own : process.execPath
}

const script = (release: string, name: string) => path.join(release, 'apps', 'api', 'src', name)

export async function command(
  s: Settings,
  release: string,
  name: string,
  owner = false,
  args: readonly string[] = [],
): Promise<string> {
  return must(
    run(nodeOf(release), [script(release, 'cli.ts'), name, ...args], {
      env: appEnvironment(s, release, { owner }),
      cwd: release,
    }),
    name,
  )
}

export const migrate = (s: Settings, release: string) => command(s, release, 'migrate', true)

export async function openShifts(s: Settings, release: string): Promise<number> {
  const out = await command(s, release, 'busy')
  return (JSON.parse(out.trim().split('\n').at(-1) ?? '') as { openShifts: number }).openShifts
}

const LOG_LIMIT = 10 * 1024 * 1024

interface Launch {
  program: string
  args: string[]
  env: Record<string, string>
  cwd: string
}

/** A program that is kept running: started again if it ends, with its output in a log of its own. */
export class KeptProcess {
  #child: ChildProcess | null = null
  #stopping = false
  #restarts = 0
  readonly #logFile: string

  constructor(logFile: string) {
    this.#logFile = logFile
  }

  get running(): boolean {
    return this.#child !== null
  }

  launch(what: Launch): void {
    this.#stopping = false
    const file = this.#logFile
    mkdirSync(path.dirname(file), { recursive: true })
    if (existsSync(file) && statSync(file).size > LOG_LIMIT) renameSync(file, `${file}.1`)
    const log = createWriteStream(file, { flags: 'a' })
    const child = spawn(what.program, what.args, {
      env: { ...process.env, ...what.env },
      cwd: what.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    child.stdout.pipe(log, { end: false })
    child.stderr.pipe(log, { end: false })
    this.#child = child
    const started = Date.now()
    child.on('exit', () => {
      log.end()
      if (this.#child !== child) return
      this.#child = null
      if (this.#stopping) return
      // A crash: start again, a little later each time it happens quickly.
      this.#restarts = Date.now() - started > 60_000 ? 0 : this.#restarts + 1
      setTimeout(
        () => {
          if (!this.#stopping && !this.#child) this.launch(what)
        },
        Math.min(1_000 * 2 ** this.#restarts, 60_000),
      ).unref()
    })
  }

  async stop(): Promise<void> {
    this.#stopping = true
    const child = this.#child
    this.#child = null
    if (!child || child.exitCode !== null) return
    const ended = new Promise((resolve) => child.once('exit', resolve))
    child.kill('SIGTERM')
    const force = setTimeout(() => child.kill('SIGKILL'), 15_000)
    await ended
    clearTimeout(force)
  }
}

export class AppProcess extends KeptProcess {
  readonly #settings: Settings

  constructor(settings: Settings) {
    super(path.join(folders(settings.home).logs, 'app.log'))
    this.#settings = settings
  }

  start(release: string): void {
    this.launch({
      program: nodeOf(release),
      args: [script(release, 'main.ts')],
      env: appEnvironment(this.#settings, release),
      cwd: release,
    })
  }

  /** Waits until the app answers as this release. */
  async healthy(withinMs = 90_000): Promise<boolean> {
    const end = Date.now() + withinMs
    while (Date.now() < end) {
      if (!this.running) return false
      const ok = await fetch(`http://127.0.0.1:${this.#settings.appPort}/api/health`)
        .then((r) => r.ok)
        .catch(() => false)
      if (ok) return true
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    return false
  }
}
