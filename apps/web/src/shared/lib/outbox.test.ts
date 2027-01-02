import { describe, expect, it } from 'vitest'
import { createOutbox } from './outbox.ts'

interface Entry {
  key: string
  qty: number
}

const setup = (kept: Entry[] = []) => {
  const world = { online: true, sent: [] as Entry[], kept, no: new Set<string>() }
  const box = createOutbox<Entry>({
    load: () => world.kept,
    keep: (entries) => {
      world.kept = [...entries]
    },
    send: async (entry) => {
      if (!world.online) throw new Error('lost')
      if (world.no.has(entry.key)) throw new Error('closed')
      world.sent.push(entry)
    },
    later: (error) => (error as Error).message === 'lost',
  })
  return { world, box }
}

describe('what waits to be sent', () => {
  it('is kept while the connection is gone and goes in the order entered, the newest of each', async () => {
    const { world, box } = setup()
    world.online = false
    await box.add({ key: 'beef', qty: 1 })
    await box.add({ key: 'rice', qty: 2 })
    await box.add({ key: 'beef', qty: 3 })
    expect(world.kept).toEqual([
      { key: 'rice', qty: 2 },
      { key: 'beef', qty: 3 },
    ])
    world.online = true
    await box.flush()
    expect(world.sent).toEqual([
      { key: 'rice', qty: 2 },
      { key: 'beef', qty: 3 },
    ])
    expect(world.kept).toEqual([])
  })

  it('survives a reload, and what the server refuses is shown instead of tried for ever', async () => {
    const { world, box } = setup([
      { key: 'beef', qty: 1 },
      { key: 'rice', qty: 2 },
    ])
    world.no.add('beef')
    await box.flush()
    expect(box.get().refused.map((r) => r.entry.key)).toEqual(['beef'])
    expect(world.sent.map((e) => e.key)).toEqual(['rice'])
    box.dismiss('beef')
    expect(box.get()).toMatchObject({ waiting: [], refused: [] })
  })
})
