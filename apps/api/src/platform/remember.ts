/**
 * Rows that several parts of one request each ask for, such as the branch or a setting, are read once a transaction.
 * A write or a row lock on the table forgets them at once, and SQL that could write anything forgets everything, so a
 * transaction never sees less than it would without this.
 */
import {
  type KyselyPlugin,
  type PluginTransformQueryArgs,
  type PluginTransformResultArgs,
  type QueryResult,
  type RootOperationNode,
  TableNode,
  type UnknownRow,
} from 'kysely'
import type { Tx } from './db.ts'

const EVERYTHING = '*'
const MAY_WRITE = /\b(insert|update|delete|truncate|merge|rollback|pg_advisory\w*)\b/i

/** One name for a table however it is written: `identity.branch`, `stock_state`, `stockState`. */
const plain = (name: string) => name.replaceAll('_', '').toLowerCase()

function tableOf(node: unknown): string {
  const inner = node as { kind?: string; node?: unknown }
  if (inner?.kind === 'AliasNode') return tableOf(inner.node)
  if (!inner || !TableNode.is(inner as never)) return EVERYTHING
  const { schema, identifier } = (inner as TableNode).table
  return plain(`${schema?.name ?? ''}.${identifier.name}`)
}

/** What a statement may change: a table, everything, or nothing. */
function writtenBy(node: RootOperationNode): string | null {
  if ('with' in node && node.with) return EVERYTHING
  switch (node.kind) {
    case 'SelectQueryNode':
      // A locking read asks for the row as it is now, after whoever held it.
      return node.endModifiers?.length ? tableOf(node.from?.froms[0]) : null
    case 'InsertQueryNode':
      return tableOf(node.into)
    case 'UpdateQueryNode':
      return tableOf(node.table)
    case 'DeleteQueryNode':
      return tableOf(node.from.froms[0])
    case 'RawNode':
      return MAY_WRITE.test(node.sqlFragments.join(' ')) ? EVERYTHING : null
    default:
      return EVERYTHING
  }
}

class Memory implements KyselyPlugin {
  readonly #kept = new Map<string, Map<string, Promise<unknown>>>()

  transformQuery({ node }: PluginTransformQueryArgs): RootOperationNode {
    const table = writtenBy(node)
    if (table === EVERYTHING) this.#kept.clear()
    else if (table) this.#kept.delete(table)
    return node
  }

  async transformResult({ result }: PluginTransformResultArgs): Promise<QueryResult<UnknownRow>> {
    return result
  }

  once<T>(table: string, key: string, load: () => Promise<T>): Promise<T> {
    const rows = this.#kept.get(plain(table)) ?? new Map<string, Promise<unknown>>()
    this.#kept.set(plain(table), rows)
    const known = rows.get(key) as Promise<T> | undefined
    if (known) return known
    const loading = load()
    rows.set(key, loading)
    loading.catch(() => rows.delete(key))
    return loading
  }
}

const memories = new WeakMap<Tx, Memory>()

/** The same transaction, with a memory. */
export function remembering(tx: Tx): Tx {
  const memory = new Memory()
  const kept = tx.withPlugin(memory)
  memories.set(kept, memory)
  return kept
}

/**
 * What `load` read before in this transaction under the same key, if nothing has touched `table` since. The answer is
 * shared: do not change it.
 */
export function once<T>(tx: Tx, table: string, key: string, load: () => Promise<T>): Promise<T> {
  return memories.get(tx)?.once(table, key, load) ?? load()
}
