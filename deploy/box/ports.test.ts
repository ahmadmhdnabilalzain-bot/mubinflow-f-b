import { createServer } from 'node:net'
import { describe, expect, it } from 'vitest'
import { choosePorts, firstFree, isFree } from './ports.ts'
import { freePort } from './test-support.ts'

describe('the ports of a new installation', () => {
  it('are the usual ones when nothing else uses them', async () => {
    expect(await choosePorts({}, async () => true)).toEqual({
      httpPort: 80,
      httpsPort: 443,
      databasePort: 5433,
      appPort: 4000,
    })
  })

  it('go around what the computer already runs, such as another web server on port 80', async () => {
    const taken = [80, 8080, 443]
    expect(await choosePorts({ appPort: 4711 }, async (port) => !taken.includes(port))).toEqual({
      httpPort: 8088,
      httpsPort: 8443,
      databasePort: 5433,
      appPort: 4711,
    })
  })

  it('are found by really trying them', async () => {
    const [port, other] = [await freePort(), await freePort()]
    const program = createServer()
    await new Promise<void>((resolve) => program.listen(port, '0.0.0.0', resolve))
    try {
      expect(await isFree(port)).toBe(false)
      expect(await firstFree([port, other])).toBe(other)
      await expect(firstFree([port])).rejects.toThrow(`Another program uses the ports ${port}`)
    } finally {
      program.close()
    }
  })
})
