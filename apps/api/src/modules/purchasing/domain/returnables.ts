/** Containers in and out of one branch, oldest first. */
export interface ContainerMove {
  type: 'received' | 'returned' | 'missing'
  qty: number
  fils: number
  date: string
}

export interface Held {
  qty: number
  fils: number
  /** When the longest-held of them came: what leaves takes the oldest first. */
  oldestOn: string | null
}

export function held(moves: readonly ContainerMove[]): Held {
  const came: { qty: number; date: string }[] = []
  let gone = 0
  let qty = 0
  let fils = 0
  for (const move of moves) {
    const sign = move.type === 'received' ? 1 : -1
    qty += sign * move.qty
    fils += sign * move.fils
    if (move.type === 'received') came.push({ qty: move.qty, date: move.date })
    else gone += move.qty
  }
  let oldestOn: string | null = null
  for (const batch of came) {
    if (gone < batch.qty) {
      oldestOn = batch.date
      break
    }
    gone -= batch.qty
  }
  return { qty, fils, oldestOn }
}

/** The deposit of some of what is held: an equal share, and all that is left with the last one. */
export const depositOf = (stock: Held, qty: number): number =>
  qty >= stock.qty ? stock.fils : Math.round((stock.fils * qty) / stock.qty)
