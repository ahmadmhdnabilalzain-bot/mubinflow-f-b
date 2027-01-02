import { readdirSync, readFileSync } from 'node:fs'
import { NOTICE_KINDS } from '@mubinflow/contracts'
import { expect, it } from 'vitest'

/** An alert that is not on the list never reaches a phone or a mail box by anybody's choice, and shows no title. */
it('every alert stock and purchasing raise can be chosen for phone, mail and WhatsApp', () => {
  const raised = ['.', '../purchasing'].flatMap((module) => {
    const folder = new URL(`${module}/application/`, import.meta.url)
    return readdirSync(folder).flatMap((file) =>
      [...readFileSync(new URL(file, folder), 'utf8').matchAll(/ctx\.notify\(\{\s*kind: ([^\n]+),/g)].flatMap(
        (m) => m[1]?.match(/(?<=')(stock|purchasing)\.[a-z_]+(?=')/g) ?? [],
      ),
    )
  })
  expect(raised).toContain('stock.low')
  expect(raised.filter((kind) => !NOTICE_KINDS[kind])).toEqual([])
})
