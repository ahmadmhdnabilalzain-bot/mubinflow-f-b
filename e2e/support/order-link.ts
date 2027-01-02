import { readFileSync } from 'node:fs'

/**
 * The link a supplier was sent. The database keeps only a fingerprint of it, so it is read from where the practice
 * sender puts what it was given.
 */
export function sentOrderLink(to: string): string {
  const port = process.env.MF_E2E_PORT ?? '4900'
  const sent = readFileSync(`.data/e2e-${port}/practice-mail.log`, 'utf8').trim().split('\n')
  const email = sent
    .map((line) => JSON.parse(line) as { to: string; text: string })
    .findLast((m) => m.to === to)
  const path = /\/supplier-order\/[\w.-]+/.exec(email?.text ?? '')?.[0]
  if (!path) throw new Error('No link was sent')
  return path
}
