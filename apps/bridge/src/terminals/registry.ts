import { readdirSync } from 'node:fs'
import type { TerminalMaker } from './types.ts'

/** Every card machine maker there is: the files of makers/. Adding a maker is adding a file; there is no list. */
const folder = new URL('./makers/', import.meta.url)
const files = readdirSync(folder)
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  .sort()
const modules = await Promise.all(
  files.map((name) => import(new URL(name, folder).href) as Promise<{ default: TerminalMaker }>),
)

export const makers: readonly TerminalMaker[] = modules.map((m) => m.default)

const byId = new Map(makers.map((maker) => [maker.id, maker]))

export const makerNamed = (id: string): TerminalMaker | undefined => byId.get(id)
