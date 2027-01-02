import type { ImportRow, ImportRowResult } from '@mubinflow/contracts'
import { type ImportedBefore, importGuests, takeBackImportedGuest } from '../../../guests/index.ts'
import { plain } from '../../domain/parse.ts'
import type { Importer, Written } from './types.ts'

const FIELD_OF: Record<string, string> = {
  no_name: 'name',
  bad_phone: 'phone',
  duplicate_in_file: 'phone',
  bad_email: 'email',
  bad_birthday: 'birthday',
}
const CODE_OF: Record<string, string> = { no_name: 'needed', duplicate_in_file: 'twice_in_file' }

export const guestImporter: Importer = {
  permission: 'guests.import',

  async run(ctx, input) {
    const text = (value: string | undefined, max: number) => plain(value).slice(0, max) || null
    const rows: ImportRow[] = input.rows.map((c) => ({
      name: plain(c.name).slice(0, 200),
      phone: text(c.phone, 40),
      email: text(c.email, 200),
      birthday: text(c.birthday, 20),
      language: text(c.language, 20),
      tags: text(c.tags, 300),
      note: text(c.note, 1000),
      companyName: text(c.companyName, 200),
      marketing: text(c.marketing, 10),
    }))
    const written: Written[] = []
    const result = await importGuests(
      ctx,
      { rows, preview: false, consentConfirmed: input.consentConfirmed },
      async ({ row, id, before }) => {
        written.push({
          what: 'guest',
          recordId: id,
          name: rows[row]?.name ?? '',
          action: before ? 'updated' : 'created',
          data: { before },
        })
      },
    )
    return {
      rows: result.rows.map(
        (r): ImportRowResult => ({
          row: r.row + 1,
          name: r.name,
          action: r.outcome === 'new' ? 'create' : r.outcome,
          problems: r.problem
            ? [{ field: FIELD_OF[r.problem] ?? null, code: CODE_OF[r.problem] ?? 'not_valid' }]
            : [],
        }),
      ),
      written,
    }
  },

  async undo(ctx, change) {
    const before = change.data.before as ImportedBefore | null
    if (!(await takeBackImportedGuest(ctx, change.recordId, before))) return 'used'
    return before ? 'restored' : 'removed'
  },
}
