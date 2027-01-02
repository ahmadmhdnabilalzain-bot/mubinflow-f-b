/** Sums up what scripts/load/trace.ts wrote: node scripts/load/trace-report.ts <file> */
import { readFileSync } from 'node:fs'

type Line = Record<
  'totalMs' | 'busyMs' | 'connectMs' | 'statements' | 'statementMs' | 'lockMs' | 'commitMs',
  number
> & {
  name: string
}

const lines = readFileSync(process.argv[2] ?? '', 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((text) => JSON.parse(text) as Line)

const average = (some: Line[], field: keyof Omit<Line, 'name'>) =>
  Math.round(some.reduce((sum, l) => sum + l[field], 0) / Math.max(1, some.length))

for (const name of [...new Set(lines.map((l) => l.name))]) {
  const all = lines.filter((l) => l.name === name).toSorted((a, b) => a.totalMs - b.totalMs)
  const groups = {
    'middle tenth': all.slice(Math.floor(all.length * 0.45), Math.ceil(all.length * 0.55)),
    'slowest 5%': all.slice(Math.floor(all.length * 0.95)),
  }
  process.stdout.write(`\n${name} (${all.length} requests), average ms\n`)
  for (const [label, some] of Object.entries(groups)) {
    const parts = (['totalMs', 'connectMs', 'lockMs', 'statementMs', 'commitMs', 'busyMs'] as const).map(
      (field) => `${field.replace('Ms', '')} ${average(some, field)}`,
    )
    process.stdout.write(`  ${label}: ${parts.join(', ')}, ${average(some, 'statements')} statements\n`)
  }
}
