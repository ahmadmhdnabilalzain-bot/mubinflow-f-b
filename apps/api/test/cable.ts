import net, { type AddressInfo } from 'node:net'

/** A network cable between two servers that a test can pull out and put back. */
export async function createCable(targetPort: number) {
  const open = new Set<net.Socket>()
  let plugged = true
  const server = net.createServer((near) => {
    if (!plugged) return near.destroy()
    const far = net.connect(targetPort, '127.0.0.1')
    for (const [a, b] of [
      [near, far],
      [far, near],
    ] as const) {
      open.add(a)
      a.pipe(b)
      a.on('error', () => b.destroy())
      a.on('close', () => {
        open.delete(a)
        b.destroy()
      })
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    unplug() {
      plugged = false
      for (const socket of open) socket.destroy()
    },
    plugIn() {
      plugged = true
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of open) socket.destroy()
        server.close(() => resolve())
      }),
  }
}
export type Cable = Awaited<ReturnType<typeof createCable>>
