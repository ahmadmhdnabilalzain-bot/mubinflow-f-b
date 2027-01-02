import type { ExportRow, GuestImportResult, ImportRow } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { type CleanRow, cleanRow } from '../domain/import.ts'
import { consentHistory, currentConsent, recordConsent } from './consent.ts'
import { createGuest, guestByPhone, lockGuest, lockPhones, refreshSearch, resolveGuest } from './profiles.ts'
import { liveGuests } from './queries.ts'

async function existingFor(ctx: Ctx, row: CleanRow) {
  if (row.phone) {
    const id = await guestByPhone(ctx, row.phone)
    return id ? resolveGuest(ctx, id) : null
  }
  if (!row.email) return null
  const found = await liveGuests(ctx)
    .select('g.id')
    .where(sql`lower(g.email)`, '=', row.email)
    .executeTakeFirst()
  return found ? resolveGuest(ctx, found.id) : null
}

async function agree(ctx: Ctx, guestId: string, row: CleanRow): Promise<void> {
  const consent = currentConsent(await consentHistory(ctx, guestId))
  const channels = [
    ...(row.phone ? (['whatsapp', 'sms'] as const) : []),
    ...(row.email ? (['email'] as const) : []),
  ]
  for (const channel of channels) {
    // A file never overrules what the guest said before.
    if (consent.answered(channel)) continue
    await recordConsent(ctx, guestId, {
      purpose: 'marketing',
      channel,
      granted: true,
      source: 'import',
      language: row.language,
    })
  }
}

/**
 * Adds a guest list from a file. Someone already known by phone or email is filled in, never overwritten.
 * With preview nothing is saved.
 */
export async function importGuests(
  ctx: Ctx,
  input: { rows: ImportRow[]; preview: boolean; consentConfirmed: boolean },
): Promise<GuestImportResult> {
  await ctx.lock('guests.import')
  const inFile = new Set<string>()
  const result: GuestImportResult = { rows: [], created: 0, updated: 0, skipped: 0 }
  for (const [index, raw] of input.rows.entries()) {
    const { row, problem: invalidBecause } = cleanRow(raw)
    const key = row.phone ?? row.email
    const problem = invalidBecause ?? (key && inFile.has(key) ? 'duplicate_in_file' : null)
    if (key) inFile.add(key)
    if (problem) {
      result.rows.push({ row: index, outcome: 'skip', problem, name: row.name })
      result.skipped += 1
      continue
    }
    if (row.phone) await lockPhones(ctx, [row.phone])
    const existing = await existingFor(ctx, row)
    result.rows.push({ row: index, outcome: existing ? 'update' : 'new', problem: null, name: row.name })
    if (existing) result.updated += 1
    else result.created += 1
    if (input.preview) continue
    let id = existing?.id
    if (existing) {
      await lockGuest(ctx, existing.id)
      await ctx.tx
        .updateTable('guests.guest')
        .set({
          email: existing.email ?? row.email,
          birthMonth: existing.birthMonth ?? row.birthday?.month ?? null,
          birthDay: existing.birthDay ?? row.birthday?.day ?? null,
          birthYear: existing.birthYear ?? row.birthday?.year ?? null,
          companyName: existing.companyName ?? row.companyName,
          note: existing.note ?? row.note,
          tags: [...new Set([...existing.tags, ...row.tags])].slice(0, 20),
        })
        .where('id', '=', existing.id)
        .execute()
      await refreshSearch(ctx, existing.id)
    } else {
      id = (
        await createGuest(
          ctx,
          {
            name: row.name,
            phones: row.phone ? [row.phone] : [],
            language: row.language,
            email: row.email,
            birthday: row.birthday,
            companyName: row.companyName,
            note: row.note,
            tags: row.tags,
            avoids: [],
          },
          'import',
          { audit: false },
        )
      ).id
    }
    if (id && row.marketing && input.consentConfirmed) await agree(ctx, id, row)
  }
  if (!input.preview) {
    await ctx.audit('guests.imported', {
      details: { created: result.created, updated: result.updated, skipped: result.skipped },
    })
    await ctx.live('guests', { branchId: null })
  }
  return result
}

/** The whole list, without allergies: health data leaves only with the person it belongs to. */
export async function exportGuests(ctx: Ctx): Promise<ExportRow[]> {
  const rows = await liveGuests(ctx)
    .select([
      'g.regularNumber',
      'g.name',
      'g.email',
      'g.birthDay',
      'g.birthMonth',
      'g.birthYear',
      'g.language',
      'g.tags',
      'g.companyName',
      'g.note',
      'h.visits',
      'h.lastVisit',
      'h.totalFils',
      'h.monthlyFils',
      sql<string | null>`(select string_agg(p.number, ', ' order by p.position) from guests.phone p
        where p.guest_id = g.id)`.as('phones'),
      sql<
        string | null
      >`(select string_agg(x.channel, ', ') from (select distinct on (c.channel) c.channel, c.granted
        from guests.consent c where c.guest_id = g.id and c.purpose = 'marketing'
        order by c.channel, c.at desc, c.row_version desc) x where x.granted)`.as('marketing'),
    ])
    .orderBy('g.name')
    .execute()
  await ctx.audit('guests.list_exported', { details: { count: rows.length } })
  const two = (n: number) => String(n).padStart(2, '0')
  return rows.map((r) => ({
    regularNumber: String(r.regularNumber),
    name: r.name,
    phones: r.phones ?? '',
    email: r.email,
    birthday:
      r.birthDay && r.birthMonth
        ? `${two(r.birthDay)}/${two(r.birthMonth)}${r.birthYear ? `/${r.birthYear}` : ''}`
        : null,
    language: r.language,
    tags: r.tags.join(', '),
    companyName: r.companyName,
    note: r.note,
    marketing: r.marketing ?? '',
    visits: r.visits ?? 0,
    lastVisit: r.lastVisit,
    totalFils: r.totalFils ?? 0,
    monthlyFils: r.monthlyFils ?? 0,
  }))
}
