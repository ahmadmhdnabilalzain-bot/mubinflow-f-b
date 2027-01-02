import { describe, expect, it } from 'vitest'
import { DOOR_AGE, FEE_RULES, SERVING, VAT_RATE, VAT_RATE_BP } from '../src/index.ts'
import * as tax from '../src/tax.ts'

/** Every tax and age figure that comes from the law says from when it applies and where it comes from. */
const figures: Record<string, unknown> = {
  VAT_RATE,
  'SERVING.alcohol': SERVING.alcohol,
  'SERVING.shisha': SERVING.shisha,
  ...Object.fromEntries(DOOR_AGE.map((rule, i) => [`DOOR_AGE.${i}`, rule])),
  ...Object.fromEntries(FEE_RULES.map((rule, i) => [`FEE_RULES.${i}.${rule.key}`, rule])),
  // Everything in tax.ts that is not a function, so that a figure added there cannot be forgotten.
  ...Object.fromEntries(Object.entries(tax).filter(([, value]) => typeof value !== 'function')),
}

describe('law figures', () => {
  it.each(Object.entries(figures))('%s has a start date and a source', (_name, figure) => {
    expect(figure).toMatchObject({
      validFrom: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      source: expect.stringMatching(/\S/),
    })
  })

  it('keeps the rate used in sums the same as the dated one', () => {
    expect(VAT_RATE_BP).toBe(VAT_RATE.rateBp)
  })
})
