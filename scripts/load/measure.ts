/** What the server and the database cost while the evening runs. Linux only. */
import { readdirSync, readFileSync } from 'node:fs'
import type { createDatabase } from '../../apps/api/src/platform/db.ts'

type Pool = ReturnType<typeof createDatabase>['pool']

const read = (file: string) => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}
const kb = (file: string, field: string) =>
  Number(new RegExp(`^${field}:\\s+(\\d+)`, 'm').exec(read(file))?.[1] ?? 0)

/** Processor seconds used by a process so far. */
const cpuSeconds = (pid: number) => {
  const fields = read(`/proc/${pid}/stat`).split(') ')[1]?.split(' ') ?? []
  return (Number(fields[11] ?? 0) + Number(fields[12] ?? 0)) / 100
}

const databaseProcesses = () =>
  readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name) && read(`/proc/${name}/comm`).trim() === 'postgres')
    .map(Number)

export function watchMemory(serverPids: number[], pool: Pool) {
  const serverSeconds = () => serverPids.reduce((sum, pid) => sum + cpuSeconds(pid), 0)
  const peak = { serverMb: 0, databaseMb: 0, waiting: 0, oldestWaitingSeconds: 0 }
  const cpuFrom = {
    server: serverSeconds(),
    database: new Map(databaseProcesses().map((p) => [p, cpuSeconds(p)])),
  }
  let databaseCpu = 0
  const last = new Map(cpuFrom.database)
  const sample = async () => {
    const serverKb = serverPids.reduce((sum, pid) => sum + kb(`/proc/${pid}/status`, 'VmRSS'), 0)
    peak.serverMb = Math.max(peak.serverMb, serverKb / 1024)
    const all = databaseProcesses()
    // Shared pages are divided among the processes that share them, so that they are counted once.
    peak.databaseMb = Math.max(
      peak.databaseMb,
      all.reduce((sum, p) => sum + kb(`/proc/${p}/smaps_rollup`, 'Pss'), 0) / 1024,
    )
    for (const p of all) {
      const now = cpuSeconds(p)
      databaseCpu += now - (last.get(p) ?? 0)
      last.set(p, now)
    }
    const { rows } = await pool.query(
      `select count(*)::int as n, coalesce(extract(epoch from now() - min(e.occurred_at)), 0)::float as oldest
       from platform.event_delivery d join platform.event e on e.id = d.event_id where d.status = 'pending'`,
    )
    peak.waiting = Math.max(peak.waiting, rows[0].n)
    peak.oldestWaitingSeconds = Math.max(peak.oldestWaitingSeconds, rows[0].oldest)
  }
  const timer = setInterval(() => void sample().catch(() => undefined), 1_000)
  return {
    async stop() {
      clearInterval(timer)
      await sample()
      return {
        ...peak,
        serverCpuSeconds: serverSeconds() - cpuFrom.server,
        databaseCpuSeconds: databaseCpu,
      }
    },
  }
}

/** Where the database spent its time, if it keeps count (pg_stat_statements). */
export async function slowestQueries(pool: Pool, limit = 12) {
  try {
    const { rows } = await pool.query(
      `select calls::int, round(total_exec_time)::int as total_ms, round(mean_exec_time::numeric, 2)::float as mean_ms,
         regexp_replace(left(query, 150), '\\s+', ' ', 'g') as query
       from pg_stat_statements where dbid = (select oid from pg_database where datname = current_database())
       order by total_exec_time desc limit $1`,
      [limit],
    )
    const all = await pool.query(
      `select round(sum(total_exec_time))::int as ms, sum(calls)::int as calls from pg_stat_statements
       where dbid = (select oid from pg_database where datname = current_database())`,
    )
    return { total: all.rows[0] as { ms: number; calls: number }, top: rows }
  } catch {
    return null
  }
}
