import { expect, it } from 'vitest'
import { sharing } from './share.ts'

/** Work that ends when the test says so. */
function slow() {
  const open: ((value: number) => void)[] = []
  let started = 0
  const make = () => {
    started += 1
    return new Promise<number>((resolve) => open.push(resolve))
  }
  const finish = async (value: number) => {
    open.shift()?.(value)
    await new Promise((resolve) => setTimeout(resolve))
  }
  return { make, finish, started: () => started }
}

it('gives everybody who waits the same next answer, and never one started before they asked', async () => {
  const share = sharing()
  const { make, finish, started } = slow()
  const first = share('kitchen', make)
  // Both came while the first was being worked out: it may not know what they know.
  const second = share('kitchen', make)
  const third = share('kitchen', make)
  expect(started()).toBe(1)
  await finish(1)
  expect(started()).toBe(2)
  await finish(2)
  expect(await Promise.all([first, second, third])).toEqual([1, 2, 2])
  share('kitchen', make)
  expect(started()).toBe(3)
})

it('keeps different questions apart, and goes on after one that failed', async () => {
  const share = sharing()
  const { make, started } = slow()
  share('one', make)
  share('two', make)
  expect(started()).toBe(2)
  const failed = share('three', () => Promise.reject(new Error('no line')))
  const after = share('three', async () => 3)
  await expect(failed).rejects.toThrow('no line')
  expect(await after).toBe(3)
})
