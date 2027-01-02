import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

/**
 * The security policy lets a page run only files of this server. A script written into the built page itself is let
 * through by its fingerprint, so that exactly that text runs and nothing else.
 */
export function inlineScriptHashes(file: string): string[] {
  if (!existsSync(file)) return []
  return [...readFileSync(file, 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, code = '']) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`,
  )
}
