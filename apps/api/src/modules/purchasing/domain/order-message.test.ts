import { expect, it } from 'vitest'
import { orderText } from './order-message.ts'

const order = {
  supplier: 'Gulf Foods',
  number: 7,
  company: 'Palm Kitchen',
  branch: 'Marina',
  lines: [{ name: 'Chicken', packName: 'Box 10 kg', packs: 2_500 }],
  expectedOn: '2027-01-04',
  note: 'Back door',
  link: 'https://example.com/supplier-order/x',
}

it('writes the order in the supplier language, with amounts and the link', () => {
  const en = orderText({ ...order, language: 'en' })
  expect(en.subject).toBe('Order 7 from Palm Kitchen')
  expect(en.body).toContain('- 2.5 x Box 10 kg: Chicken')
  expect(en.body).toContain('Please deliver by 4 January.')
  expect(en.body).toContain('Back door')
  expect(en.body).toContain(order.link)
  const ar = orderText({ ...order, language: 'ar' })
  expect(ar.subject).toContain('طلب شراء 7')
  expect(ar.body).toContain('- 2.5 x Box 10 kg: Chicken')
  expect(ar.body).toContain('4 يناير')
})

it('leaves out what was not given', () => {
  const { body } = orderText({ ...order, language: 'en', expectedOn: null, note: null })
  expect(body).not.toContain('deliver by')
})
