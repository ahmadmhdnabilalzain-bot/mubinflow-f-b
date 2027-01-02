import { expect, it, vi } from 'vitest'
import { coalesce } from './coalesce.ts'

/** Reads that finish when the test says so. */
function slowReads() {
  const waiting: (() => void)[] = []
  let started = 0
  const read = coalesce(() => {
    started += 1
    return new Promise<void>((resolve) => waiting.push(resolve))
  })
  const finish = async () => {
    waiting.shift()?.()
    await new Promise((resolve) => setTimeout(resolve))
  }
  return { read, finish, started: () => started }
}

it('reads once more after a read, however many changes arrived while it ran', async () => {
  const { read, finish, started } = slowReads()
  read()
  read()
  read()
  expect(started()).toBe(1)
  await finish()
  expect(started()).toBe(2)
  await finish()
  expect(started()).toBe(2)
})

it('reads straight away again once it is quiet', async () => {
  const { read, finish, started } = slowReads()
  read()
  await finish()
  read()
  expect(started()).toBe(2)
})

it('goes on after a read that failed', async () => {
  let calls = 0
  const read = coalesce(async () => {
    calls += 1
    if (calls === 1) throw new Error('no line')
  })
  await expect(read()).rejects.toThrow('no line')
  await read()
  expect(calls).toBe(2)
})

it('leaves a pause between two reads while changes keep coming, and none after a quiet spell', async () => {
  vi.useFakeTimers()
  const at: number[] = []
  const from = Date.now()
  const read = coalesce(async () => {
    at.push(Date.now() - from)
  }, 1_000)
  read()
  await vi.advanceTimersByTimeAsync(100)
  read()
  read()
  await vi.advanceTimersByTimeAsync(5_000)
  read()
  await vi.advanceTimersByTimeAsync(0)
  expect(at).toEqual([0, 1_000, 5_100])
  vi.useRealTimers()
})
