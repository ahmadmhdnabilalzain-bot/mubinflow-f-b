import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type Entry, zip } from './infrastructure/zip.ts'

async function archive(count: number, limits?: { bytes: number; files: number }) {
  async function* entries(): AsyncGenerator<Entry> {
    for (let i = 0; i < count; i++) yield { name: `f/${i}.csv`, data: Buffer.from(`row ${i}\n`) }
  }
  const parts: Buffer[] = []
  for await (const part of zip(entries(), limits)) parts.push(part)
  return Buffer.concat(parts)
}

/** Opened by a program that is not ours: Info-ZIP tests every file against its checksum. */
async function unzips(data: Buffer, last: string) {
  const dir = await mkdtemp(join(tmpdir(), 'mf-zip-'))
  try {
    const path = join(dir, 'export.zip')
    await writeFile(path, data)
    execFileSync('unzip', ['-tqq', path], { stdio: 'pipe' })
    return execFileSync('unzip', ['-p', path, last], { encoding: 'utf8' })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const ZIP64_END = Buffer.from([0x50, 0x4b, 0x06, 0x06])

describe('the export archive', () => {
  it('stays a plain ZIP while everything fits', async () => {
    const data = await archive(3)
    expect(data.includes(ZIP64_END)).toBe(false)
    await expect(unzips(data, 'f/2.csv')).resolves.toBe('row 2\n')
  })

  it('holds more files than a plain ZIP can count', { timeout: 120_000 }, async () => {
    const data = await archive(70_000)
    expect(data.includes(ZIP64_END)).toBe(true)
    await expect(unzips(data, 'f/69999.csv')).resolves.toBe('row 69999\n')
  })

  it('finds files that start beyond what four bytes can say', async () => {
    const data = await archive(20, { bytes: 200, files: 0xffff })
    expect(data.includes(ZIP64_END)).toBe(true)
    await expect(unzips(data, 'f/19.csv')).resolves.toBe('row 19\n')
  })
})
