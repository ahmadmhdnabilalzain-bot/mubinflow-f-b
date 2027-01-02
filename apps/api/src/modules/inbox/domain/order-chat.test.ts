import { describe, expect, it } from 'vitest'
import { asksSameAgain, asksToOrder, mentionsAllergy } from './chat.ts'

describe('what a message asks for', () => {
  it('starts ordering only on a clear wish', () => {
    for (const t of ['order', 'Order!', "I'd like to order", 'can I order please?', 'أريد أن أطلب', 'طلب']) {
      expect(asksToOrder(t), t).toBe(true)
    }
    for (const t of [
      'where is my order?',
      'my order was cold',
      'cancel the order',
      'وين طلبي',
      'book a table',
    ]) {
      expect(asksToOrder(t), t).toBe(false)
    }
  })

  it('knows "the same again" in both languages', () => {
    for (const t of ['same again', 'The same please', 'my usual', 'نفس الطلب', 'مثل المرة الماضية']) {
      expect(asksSameAgain(t), t).toBe(true)
    }
    expect(asksSameAgain('is it the same chef?')).toBe(false)
  })

  it('leaves anything about allergies to a person', () => {
    for (const t of [
      'I have a nut allergy',
      'no peanuts please',
      'is it gluten free',
      'عندي حساسية',
      'بدون مكسرات',
    ]) {
      expect(mentionsAllergy(t), t).toBe(true)
    }
    for (const t of ['same again', 'a table for two', 'what time do you close']) {
      expect(mentionsAllergy(t), t).toBe(false)
    }
  })
})
