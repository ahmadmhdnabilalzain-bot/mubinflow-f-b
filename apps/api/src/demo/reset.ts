import pg from 'pg'

/**
 * Why the database may not be thrown away and built again, or null when it may: the installation must say it is a
 * demo, and hold no company that was not made to be one.
 */
export async function refusal(flag: string | undefined, databaseUrl: string): Promise<string | null> {
  if (flag !== '1') return 'Set MF_DEMO=1 on an installation that holds nothing but demos'
  const client = new pg.Client({ connectionString: databaseUrl })
  await client.connect()
  try {
    const { rows } = await client.query<{ real: number }>(
      'select count(*)::int as real from identity.company where not demo',
    )
    const real = rows[0]?.real ?? 0
    return real === 0 ? null : `Refusing: ${real} companies here are not demos`
  } finally {
    await client.end()
  }
}
