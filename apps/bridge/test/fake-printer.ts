import { type AddressInfo, createServer, type Socket } from 'node:net'

/** A network printer that keeps every byte it gets and answers status questions as told. */
export async function fakePrinter() {
  const pages: Buffer[] = []
  const state = { paper: 0x12, open: false, silent: false }
  const sockets = new Set<Socket>()
  const server = createServer((socket) => {
    sockets.add(socket)
    const chunks: Buffer[] = []
    socket.on('data', (data: Buffer) => {
      // Status questions come alone, before the page.
      if (data.length === 3 && data[0] === 0x10 && data[1] === 0x04) {
        if (!state.silent) socket.write(Uint8Array.of(data[2] === 4 ? state.paper : state.open ? 0x16 : 0x12))
        return
      }
      chunks.push(data)
    })
    socket.on('error', () => {})
    socket.on('end', () => {
      if (chunks.length) pages.push(Buffer.concat(chunks))
      socket.end()
      sockets.delete(socket)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    address: `127.0.0.1:${port}`,
    pages,
    state,
    /** Switched off: connections are refused. */
    async unplug() {
      for (const socket of sockets) socket.destroy()
      await new Promise((resolve) => server.close(resolve))
    },
    async plugIn() {
      await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
    },
    close: () => {
      for (const socket of sockets) socket.destroy()
      server.close()
    },
  }
}
export type FakePrinter = Awaited<ReturnType<typeof fakePrinter>>

/** Reads the picture back out of the bytes, so a test can look at what the printer got. */
export function readPage(bytes: Buffer): {
  width: number
  height: number
  drawer: boolean
  cut: boolean
  dots: Buffer
} {
  let at = 0
  let drawer = false
  let cut = false
  let width = 0
  const bands: Buffer[] = []
  while (at < bytes.length) {
    const [a, b] = [bytes[at], bytes[at + 1]]
    if (a === 0x1b && b === 0x40) at += 2
    else if (a === 0x1b && b === 0x70) {
      drawer = true
      at += 5
    } else if (a === 0x1d && b === 0x76) {
      const row = (bytes[at + 4] as number) + (bytes[at + 5] as number) * 256
      const rows = (bytes[at + 6] as number) + (bytes[at + 7] as number) * 256
      width = row * 8
      bands.push(bytes.subarray(at + 8, at + 8 + row * rows))
      at += 8 + row * rows
    } else if (a === 0x1d && b === 0x56) {
      cut = true
      at += 4
    } else if (a === 0x1b && b === 0x64) at += 3
    else throw new Error(`Unknown command at ${at}`)
  }
  const dots = Buffer.concat(bands)
  return { width, height: width ? dots.length / (width / 8) : 0, drawer, cut, dots }
}
