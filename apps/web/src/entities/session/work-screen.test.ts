import { type BuiltinRole, permissionsOf } from '@mubinflow/contracts'
import { describe, expect, it } from 'vitest'
import { screenAfterEmailSignIn } from './work-screen.ts'

const screenOf = (role: BuiltinRole) => screenAfterEmailSignIn(new Set<string>(permissionsOf(role)))

describe('where somebody lands after signing in with their e-mail', () => {
  it('is their work screen for those who serve and cook', () => {
    expect(screenOf('cashier')).toBe('/pos/till')
    expect(screenOf('waiter')).toBe('/pos')
    expect(screenOf('kitchen')).toBe('/pos/kitchen')
  })

  it('stays the office for those who run the business', () => {
    for (const role of ['owner', 'manager', 'accountant'] as const) expect(screenOf(role)).toBe('/')
  })

  it('is the home page for somebody with nothing on the floor', () => {
    expect(screenAfterEmailSignIn(new Set())).toBe('/')
    expect(screenOf('store_keeper')).toBe('/')
  })
})

describe('a driver signing in with their e-mail', () => {
  it('lands on their deliveries', () => {
    expect(screenOf('driver')).toBe('/pos/my-deliveries')
  })
})
