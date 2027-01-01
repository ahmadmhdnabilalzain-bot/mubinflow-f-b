import { existsSync } from 'node:fs'
import path from 'node:path'

/** Loads the `.env` of this working copy. Values already in the environment win. */
export function loadEnv(): void {
  const file = path.resolve(import.meta.dirname, '../.env')
  if (existsSync(file)) process.loadEnvFile(file)
}
