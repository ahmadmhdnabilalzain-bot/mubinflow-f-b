import { describe, expect, it } from 'vitest'
import { loadConfig } from './config.ts'

const real = {
  NODE_ENV: 'production',
  MF_SECRET_KEY: 'a7'.repeat(32),
  MF_DATABASE_URL: 'postgres://mubinflow_app:b9xK2@db:5432/mubinflow',
  MF_ADMIN_DATABASE_URL: 'postgres://mubinflow:Qw81z@db:5432/mubinflow',
  MF_PUBLIC_URL: 'https://app.example.com',
}

describe('settings of a server in real use', () => {
  it('starts with its own secrets', () => {
    expect(loadConfig(real)).toMatchObject({ env: 'production', proxies: 1 })
  })

  it('never needs to know the owner of the database', () => {
    const { MF_ADMIN_DATABASE_URL: _, ...app } = real
    expect(loadConfig({ ...app, MF_CLOUD_URL: '' })).toMatchObject({ adminDatabaseUrl: null, cloudUrl: null })
  })

  it.each([
    ['no secret key', { MF_SECRET_KEY: undefined }, 'MF_SECRET_KEY'],
    ['the development key', { MF_SECRET_KEY: '11'.repeat(32) }, 'MF_SECRET_KEY'],
    ['no database address', { MF_DATABASE_URL: undefined }, 'MF_DATABASE_URL'],
    [
      'the development password',
      { MF_DATABASE_URL: 'postgres://mubinflow_app:mubinflow_app@db:5432/mubinflow' },
      'MF_DATABASE_URL',
    ],
    [
      'the development password of the administrator',
      { MF_ADMIN_DATABASE_URL: 'postgres://mubinflow:mubinflow@db:5432/mubinflow' },
      'MF_ADMIN_DATABASE_URL',
    ],
    ['the development web address', { MF_PUBLIC_URL: undefined }, 'MF_PUBLIC_URL'],
  ])('refuses %s, and names the setting without showing its value', (_, change, setting) => {
    const start = () => loadConfig({ ...real, ...change })
    expect(start).toThrow(setting)
    expect(start).not.toThrow('mubinflow_app@')
  })

  it('needs nothing set for development', () => {
    expect(loadConfig({})).toMatchObject({ env: 'development', proxies: 0 })
  })
})
