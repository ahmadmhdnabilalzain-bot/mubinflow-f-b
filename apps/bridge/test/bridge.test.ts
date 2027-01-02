import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { Journal } from '../src/journal.ts'
import { NotPrinted, print } from '../src/printer.ts'
import { readWeight, weigh } from '../src/scale.ts'
import { ngeniusResult, terminalFor, testTerminal } from '../src/terminal.ts'
import { fakePrinter } from './fake-printer.ts'

const dir = mkdtempSync(path.join(tmpdir(), 'mf-journal-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('the journal', () => {
  it('remembers after a restart, also when the last line was cut off by a power failure', () => {
    const first = new Journal(dir)
    first.started('a:1')
    first.started('b:1')
    first.finished('b:1', { result: 'done' })
    appendFileSync(path.join(dir, 'journal.jsonl'), '{"id":"c:1","res')
    const second = new Journal(dir)
    expect(second.of('a:1')).toBeNull()
    expect(second.of('b:1')).toEqual({ result: 'done' })
    expect(second.of('c:1')).toBeUndefined()
  })
})

describe('a network printer', () => {
  it('gets exactly the bytes, and says what it knows about its paper', async () => {
    const printer = await fakePrinter()
    const page = Buffer.from([0x1b, 0x40, 1, 2, 3])
    expect(await print('network', printer.address, page)).toBe('ok')
    printer.state.paper = 0x1e
    expect(await print('network', printer.address, page)).toBe('paper_low')
    expect(printer.pages).toEqual([page, page])
    printer.state.open = true
    printer.state.paper = 0x12
    await expect(print('network', printer.address, page)).rejects.toMatchObject({ status: 'cover_open' })
    printer.state.open = false
    printer.state.silent = true
    // Many cheap printers never answer a question. They still print.
    expect(await print('network', printer.address, page)).toBe('unknown')
    await printer.unplug()
    await expect(print('network', printer.address, page)).rejects.toBeInstanceOf(NotPrinted)
    expect(printer.pages).toHaveLength(3)
  })

  it('reports a port that is not there as not printed', async () => {
    await expect(print('usb', path.join(dir, 'no-such-port'), new Uint8Array([1]))).rejects.toBeInstanceOf(
      NotPrinted,
    )
  })
})

describe('the scale', () => {
  it('reads steady weights and ignores moving ones', async () => {
    expect(readWeight('ST,GS,+  0.350kg')).toBe(350)
    expect(readWeight('   1.2 kg')).toBe(1200)
    expect(readWeight('350 g')).toBe(350)
    expect(readWeight('US,GS,+  0.350kg')).toBeNull()
    expect(readWeight('-0.010kg')).toBeNull()
    expect(readWeight('hello')).toBeNull()
    expect(await weigh('test', '')).toBe(350)
    await expect(weigh('serial', path.join(dir, 'no-scale'))).rejects.toBeInstanceOf(NotPrinted)
  })
})

describe('card terminals', () => {
  it('approves, declines, loses and cancels on the test terminal', async () => {
    const terminal = testTerminal(5)
    expect(await terminal.sale('abc123456', 10_000)).toEqual({ result: 'approved', slip: 'TEST-123456' })
    expect(await terminal.sale('b', 10_051)).toEqual({ result: 'declined' })
    expect(await terminal.sale('c', 10_013)).toMatchObject({ result: 'unsure' })
    expect(await terminal.inquire('c')).toEqual({ result: 'unsure' })
    expect(await terminal.inquire('abc123456')).toMatchObject({ result: 'approved' })
    const pending = terminal.sale('d', 10_000)
    await terminal.cancel('d')
    expect(await pending).toEqual({ result: 'cancelled' })
  })

  it('maps the N-Genius payment states, and never guesses', () => {
    expect(ngeniusResult('PURCHASED', 'R1')).toEqual({ result: 'approved', slip: 'R1' })
    expect(ngeniusResult('CAPTURED')).toEqual({ result: 'approved' })
    expect(ngeniusResult('FAILED')).toEqual({ result: 'declined' })
    expect(ngeniusResult('REVERSED')).toEqual({ result: 'cancelled' })
    expect(ngeniusResult('PENDING')).toMatchObject({ result: 'unsure' })
    expect(ngeniusResult('SOMETHING_NEW')).toMatchObject({ result: 'unsure' })
  })

  it('sends nothing to N-Genius until it is connected', async () => {
    const setup = { address: '', values: {}, testMode: false }
    await expect(terminalFor('ngenius', setup, testTerminal()).sale('a', 100)).rejects.toThrow(
      /Network International/,
    )
  })
})
