import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { coalesce, gapFor } from './coalesce.ts'

/** A read that takes longer than this is taken to be lost, for example on a dropped Wi-Fi, and started anew. */
const LOST_AFTER = 8_000

const readers = new WeakMap<QueryClient, Map<string, () => Promise<void>>>()

/** After an announcement: reads what is shown again, one read at a time for each thing shown. */
export function refreshLive(client: QueryClient, queryKey: QueryKey): void {
  const name = JSON.stringify(queryKey)
  const known = readers.get(client) ?? new Map<string, () => Promise<void>>()
  readers.set(client, known)
  let read = known.get(name)
  if (!read) {
    // The second part of a key is the path of its endpoint (keyOf in hooks.ts).
    read = coalesce(() => readAgain(client, queryKey), gapFor(queryKey[1]))
    known.set(name, read)
  }
  void read()
}

async function readAgain(client: QueryClient, queryKey: QueryKey): Promise<void> {
  // A read already on its way may answer from before the change: let it finish, then ask.
  if (client.isFetching({ queryKey }) > 0) await waitFor(client, queryKey)
  await waitFor(client, queryKey)
}

/** Joins the read under way, or starts one. */
async function waitFor(client: QueryClient, queryKey: QueryKey): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const lost = new Promise<'lost'>((resolve) => {
    timer = setTimeout(resolve, LOST_AFTER, 'lost')
  })
  const done = await Promise.race([client.invalidateQueries({ queryKey }, { cancelRefetch: false }), lost])
  clearTimeout(timer)
  if (done === 'lost') await client.invalidateQueries({ queryKey })
}
