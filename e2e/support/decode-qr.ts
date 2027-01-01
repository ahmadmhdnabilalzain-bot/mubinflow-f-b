/**
 * Reads the text back out of a clean QR drawing, so tests prove that what is printed says what it should.
 * It knows byte mode, versions 1 to 10 at error level H, which covers table addresses. It does not repair damage:
 * the drawing must be exact.
 */

/** Per version: blocks as [how many, data bytes each], and error bytes per block. Level H. */
const BLOCKS: Record<number, { groups: [number, number][]; ecc: number }> = {
  1: { ecc: 17, groups: [[1, 9]] },
  2: { ecc: 28, groups: [[1, 16]] },
  3: { ecc: 22, groups: [[2, 13]] },
  4: { ecc: 16, groups: [[4, 9]] },
  5: {
    ecc: 22,
    groups: [
      [2, 11],
      [2, 12],
    ],
  },
  6: { ecc: 28, groups: [[4, 15]] },
  7: {
    ecc: 26,
    groups: [
      [4, 13],
      [1, 14],
    ],
  },
  8: {
    ecc: 26,
    groups: [
      [4, 14],
      [2, 15],
    ],
  },
  9: {
    ecc: 24,
    groups: [
      [4, 12],
      [4, 13],
    ],
  },
  10: {
    ecc: 28,
    groups: [
      [6, 15],
      [2, 16],
    ],
  },
}
const ALIGNMENT: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
}
const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
]

/** The dark modules of a path made of "M x y h1v1h-1z" squares, without the quiet zone. */
function matrix(path: string, size: number, quiet: number): boolean[][] {
  const n = size - quiet * 2
  const grid = Array.from({ length: n }, () => Array<boolean>(n).fill(false))
  for (const [, x, y] of path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
    const row = grid[Number(y) - quiet]
    if (!row) throw new Error('A module lies in the quiet zone')
    row[Number(x) - quiet] = true
  }
  return grid
}

export function decodeQr(path: string, size: number, quiet = 4): string {
  const grid = matrix(path, size, quiet)
  const n = grid.length
  const version = (n - 17) / 4
  const layout = BLOCKS[version]
  if (!layout) throw new Error(`Unexpected version ${version}`)
  const dark = (x: number, y: number) => grid[y]?.[x] === true

  // The finder pattern in the corner proves the drawing is a QR code the right way round.
  for (const [x, y, expected] of [
    [0, 0, true],
    [1, 1, false],
    [3, 3, true],
    [7, 7, false],
  ] as const) {
    if (dark(x, y) !== expected) throw new Error('No finder pattern')
  }

  const formatCells: [number, number][] = [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8],
  ]
  const format = formatCells.reduce((bits, [x, y], i) => bits | (Number(dark(x, y)) << i), 0) ^ 0x5412
  const data = format >> 10
  if (data >> 3 !== 2) throw new Error('Not error level H')
  const mask = MASKS[data & 7] as (x: number, y: number) => boolean

  const reserved = (x: number, y: number) => {
    if (x === 6 || y === 6) return true
    if ((x < 9 && y < 9) || (x >= n - 8 && y < 9) || (x < 9 && y >= n - 8)) return true
    if (version >= 7 && ((x >= n - 11 && y < 6) || (y >= n - 11 && x < 6))) return true
    const centres = ALIGNMENT[version] ?? []
    const last = centres.at(-1)
    return centres.some((cx) =>
      centres.some(
        (cy) =>
          !((cx === 6 && cy === 6) || (cx === 6 && cy === last) || (cx === last && cy === 6)) &&
          Math.abs(x - cx) <= 2 &&
          Math.abs(y - cy) <= 2,
      ),
    )
  }

  const bits: number[] = []
  for (let right = n - 1; right > 0; right -= 2) {
    if (right === 6) right -= 1
    for (let step = 0; step < n; step++) {
      const upward = ((right + 1) & 2) === 0
      const y = upward ? n - 1 - step : step
      for (const x of [right, right - 1]) {
        if (!reserved(x, y)) bits.push(Number(dark(x, y) !== mask(x, y)))
      }
    }
  }
  const bytes: number[] = []
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(bits.slice(i, i + 8).reduce((value, bit) => (value << 1) | bit, 0))
  }

  // Data bytes are dealt to the blocks one at a time.
  const lengths = layout.groups.flatMap(([count, length]) => Array<number>(count).fill(length))
  const blocks = lengths.map(() => [] as number[])
  let next = 0
  for (let i = 0; i < Math.max(...lengths); i++) {
    for (const [b, length] of lengths.entries()) if (i < length) blocks[b]?.push(bytes[next++] ?? 0)
  }

  const stream = blocks.flat().flatMap((byte) => Array.from({ length: 8 }, (_, i) => (byte >> (7 - i)) & 1))
  let at = 0
  const take = (count: number) => {
    let value = 0
    for (let i = 0; i < count; i++) value = (value << 1) | (stream[at++] ?? 0)
    return value
  }
  if (take(4) !== 4) throw new Error('Not byte mode')
  const length = take(version < 10 ? 8 : 16)
  return new TextDecoder().decode(new Uint8Array(Array.from({ length }, () => take(8))))
}
