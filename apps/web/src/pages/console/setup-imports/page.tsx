import {
  catalogApi,
  IMPORT_COLUMNS,
  IMPORT_KINDS,
  type ImportKind,
  type ImportRowResult,
  type ImportRun,
  type Permission,
  setupApi,
} from '@mubinflow/contracts'
import { ChevronLeft } from 'lucide-react'
import { useId, useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { WaitingDishes } from '@/features/catalog/waiting-dishes.tsx'
import { guessMatches } from '@/features/setup/columns.ts'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { readSheetFile, saveSheet } from '@/shared/lib/spreadsheet'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  ConfirmDialog,
  PageHeader,
  QueryView,
  SelectField,
  Table,
  useErrorText,
  useToast,
} from '@/shared/ui'

const NEEDS: Record<ImportKind, Permission> = {
  menu: 'catalog.manage_menu',
  suppliers: 'purchasing.suppliers',
  ingredients: 'stock.manage',
  recipes: 'stock.recipes',
  guests: 'guests.import',
  gift_cards: 'guests.credit',
  points: 'guests.loyalty',
  staff: 'identity.manage_users',
}

type Matches = Record<string, number>

/** One way in for every kind of file: pick it, match the columns, check, take it in. Any of it can be undone. */
export default function ImportsPage() {
  const t = useT('setup')
  const { can } = useSession()
  const kinds = IMPORT_KINDS.filter((k) => can(NEEDS[k]))
  const [kind, setKind] = useState<ImportKind>(kinds[0] ?? 'menu')
  return (
    <>
      <Link to="/setup" className="mb-3 inline-flex items-center gap-1 text-sm text-ink-soft hover:underline">
        <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden />
        {t('title')}
      </Link>
      <PageHeader title={t('import.title')} intro={t('import.intro')} />
      <div className="grid gap-5">
        <Card title={t('import.what_step')}>
          <SelectField
            className="max-w-md"
            label={t('import.what')}
            hint={t(`import.hint.${kind}`)}
            value={kind}
            onChange={(e) => setKind(e.target.value as ImportKind)}
            options={kinds.map((k) => ({ value: k, label: t(`import.kind.${k}`) }))}
          />
        </Card>
        <FileSteps key={kind} kind={kind} />
        {kind === 'menu' && <WaitingDishes />}
        <History />
      </div>
    </>
  )
}

function FileSteps({ kind }: { kind: ImportKind }) {
  const t = useT('setup')
  const localName = useLocalName()
  const { lang } = useI18n()
  const errorText = useErrorText('setup')
  const fileId = useId()
  const columns = IMPORT_COLUMNS[kind]
  const labels = Object.fromEntries(columns.map((c) => [c.key, t(`column.${c.key}`)]))
  const menus = useApi(catalogApi.listMenus, { enabled: kind === 'menu' })
  const [sheet, setSheet] = useState<string[][] | null>(null)
  const [fileName, setFileName] = useState('')
  const [matches, setMatches] = useState<Matches>({})
  const [broken, setBroken] = useState(false)
  const [menuId, setMenuId] = useState('')
  const [consent, setConsent] = useState(false)
  const [checked, setChecked] = useState(false)
  const run = useAction(setupApi.runImport, { refreshes: [setupApi.listImports, setupApi.status] })

  const headings = sheet?.[0] ?? []
  const liveMenu = kind === 'menu' && menus.data?.find((m) => m.id === menuId)?.status === 'live'
  // A live menu takes a new dish only when somebody has said its allergens are right.
  const confirmed: Record<string, string> = liveMenu && checked ? { allergensConfirmed: 'yes' } : {}
  const rows = (sheet?.slice(1) ?? []).map((row) => ({
    ...Object.fromEntries(Object.entries(matches).map(([key, i]) => [key, row[i] ?? ''])),
    ...confirmed,
  }))
  const tooMany = rows.length > 2000
  const used = new Set(Object.values(matches))
  const unused = headings.filter((h, i) => h.trim() && !used.has(i))
  const missing = columns.filter((c) => c.required && matches[c.key] === undefined)
  const send = (apply: boolean) =>
    run.mutate({
      body: { kind, apply, fileName, rows, menuId: menuId || null, consentConfirmed: consent },
    })

  const choose = async (file: File | undefined) => {
    if (!file) return
    run.reset()
    try {
      const read = await readSheetFile(file)
      setSheet(read)
      setFileName(file.name)
      setMatches(guessMatches(kind, read[0] ?? [], labels))
      setBroken(read.length < 2)
    } catch {
      setSheet(null)
      setBroken(true)
    }
  }
  /** An empty file with the right headings, for people who type the list by hand. */
  const template = () =>
    void saveSheet(
      kind,
      columns.map((c) => ({ header: labels[c.key] ?? c.key, value: () => '' })),
      [],
    )

  const result = run.data
  const good = result?.rows.filter((r) => r.action !== 'skip').length ?? 0
  const bad = result ? result.rows.length - good : 0

  return (
    <>
      <Card title={t('import.file_step')}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="grid min-w-0 gap-1.5">
            <label htmlFor={fileId} className="text-sm font-medium">
              {t('import.file')}
            </label>
            <input
              id={fileId}
              type="file"
              accept=".xlsx,.csv"
              className="w-full min-w-0 rounded-control border border-line bg-surface p-2"
              onChange={(e) => choose(e.target.files?.[0])}
            />
          </div>
          <Button variant="quiet" onClick={template}>
            {t('import.template')}
          </Button>
        </div>
        {broken && (
          <p role="alert" className="mt-3 text-danger">
            {t('import.unreadable')}
          </p>
        )}
      </Card>

      {sheet && rows.length > 0 && (
        <Card title={t('import.match_step')}>
          <p className="mb-4 text-ink-soft">{t('import.match_hint', { count: rows.length })}</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {columns.map((c) => (
              <SelectField
                key={c.key}
                label={c.required ? `${labels[c.key]} *` : (labels[c.key] ?? c.key)}
                placeholder={t('import.not_in_file')}
                options={headings.map((h, i) => ({ value: String(i), label: h || `${i + 1}` }))}
                value={matches[c.key] === undefined ? '' : String(matches[c.key])}
                onChange={(e) => {
                  const next = { ...matches }
                  if (e.target.value === '') delete next[c.key]
                  else next[c.key] = Number(e.target.value)
                  setMatches(next)
                  run.reset()
                }}
              />
            ))}
          </div>
          {unused.length > 0 && (
            <p className="mt-3 text-warn" role="status">
              {t('import.unused', { columns: unused.join(lang === 'ar' ? '، ' : ', ') })}
            </p>
          )}
          {kind === 'menu' && (
            <SelectField
              className="mt-4 max-w-md"
              label={t('import.menu')}
              hint={t('import.menu_hint')}
              placeholder={t('import.new_menu')}
              options={(menus.data ?? [])
                .filter((m) => m.status !== 'archived')
                .map((m) => ({ value: m.id, label: localName(m) }))}
              value={menuId}
              onChange={(e) => {
                setMenuId(e.target.value)
                run.reset()
              }}
            />
          )}
          {liveMenu && (
            <div className="mt-4 grid gap-2">
              <p className="text-ink-soft">{t('import.live_menu')}</p>
              <CheckboxField
                label={t('import.checked')}
                checked={checked}
                onChange={(next) => {
                  setChecked(next)
                  run.reset()
                }}
              />
            </div>
          )}
          {kind === 'guests' && matches.marketing !== undefined && (
            <div className="mt-4">
              <CheckboxField label={t('import.consent')} checked={consent} onChange={setConsent} />
            </div>
          )}
          {tooMany && <p className="mt-3 text-danger">{t('import.too_many')}</p>}
          {missing.length > 0 && (
            <p className="mt-3 text-warn">
              {t('import.match_first', { what: missing.map((c) => labels[c.key]).join(' + ') })}
            </p>
          )}
          <Button
            className="mt-4"
            busy={run.isPending}
            disabled={missing.length > 0 || tooMany}
            onClick={() => send(false)}
          >
            {t('import.check')}
          </Button>
        </Card>
      )}

      {run.error && (
        <p role="alert" className="text-danger">
          {errorText(run.error)}
        </p>
      )}
      {result && (
        <section className="grid gap-3">
          <p className="font-semibold" role="status">
            {result.applied ? t('import.done', { count: good }) : t('import.ready', { count: good })}
            {bad > 0 && ` ${t('import.skipped', { count: bad })}`}
          </p>
          {!result.applied && good > 0 && (
            <Button className="justify-self-start" busy={run.isPending} onClick={() => send(true)}>
              {t('import.apply', { count: good })}
            </Button>
          )}
          <Results rows={result.rows} labels={labels} />
        </section>
      )}
    </>
  )
}

function Results({ rows, labels }: { rows: ImportRowResult[]; labels: Record<string, string> }) {
  const t = useT('setup')
  const { lookup } = useI18n()
  // The modules have codes of their own; one without its own words here is simply a value that cannot be used.
  const known = (code: string) =>
    lookup('setup', `problem.${code}`) ??
    lookup('setup', `errors.${code}`) ??
    lookup('common', `errors.${code}`) ??
    t('problem.not_valid')
  const format = useFormat()
  return (
    <Table
      caption={t('import.results')}
      // The rows that need a person come first.
      rows={[...rows].sort((a, b) => b.problems.length - a.problems.length || a.row - b.row).slice(0, 500)}
      rowKey={(r) => String(r.row)}
      columns={[
        { key: 'row', header: t('import.row'), cell: (r) => r.row },
        { key: 'name', header: t('column.name'), cell: (r) => r.name },
        ...(rows.some((r) => r.priceFils !== undefined)
          ? [
              {
                key: 'price',
                header: t('column.price'),
                align: 'end' as const,
                cell: (r: ImportRowResult) => (r.priceFils === undefined ? '' : format.money(r.priceFils)),
              },
            ]
          : []),
        {
          key: 'action',
          header: t('import.outcome'),
          cell: (r) => (
            <Badge tone={r.action === 'skip' ? 'warn' : 'good'}>{t(`import.action.${r.action}`)}</Badge>
          ),
        },
        {
          key: 'problems',
          header: t('import.problems'),
          cell: (r) =>
            r.problems
              .map((p) => {
                const text = p.code.startsWith('publish_')
                  ? t(`catalog:check.${p.code.slice(8)}`, { date: '' })
                  : known(p.code)
                return p.field && labels[p.field] ? `${labels[p.field]}: ${text}` : text
              })
              .join(' · '),
        },
      ]}
    />
  )
}

function History() {
  const t = useT('setup')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('setup')
  const runs = useApi(setupApi.listImports, { live: ['setup'] })
  const [asked, setAsked] = useState<ImportRun | null>(null)
  const undo = useAction(setupApi.undoImport, { refreshes: [setupApi.listImports, setupApi.status] })
  const kept = undo.data?.kept ?? []
  return (
    <Card title={t('history.title')}>
      {kept.length > 0 && (
        <div role="status" className="mb-4 rounded-control bg-warn-soft p-3">
          <p className="font-semibold">{t('history.kept')}</p>
          <ul>
            {kept.map((k) => (
              <li key={`${k.name}-${k.reason}`}>
                {k.name}: {t(`history.reason.${k.reason}`)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <QueryView query={runs}>
        {(data) =>
          data.length === 0 ? (
            <p className="text-ink-soft">{t('history.empty')}</p>
          ) : (
            <Table
              caption={t('history.title')}
              rows={data}
              rowKey={(r) => r.id}
              columns={[
                {
                  key: 'what',
                  header: t('import.what'),
                  cell: (r) => (
                    <>
                      <span className="block font-medium">{t(`import.kind.${r.kind}`)}</span>
                      <span className="block text-sm text-ink-soft">
                        {r.source.startsWith('sample:') ? t('history.sample') : r.source}
                      </span>
                    </>
                  ),
                },
                {
                  key: 'when',
                  header: t('history.when'),
                  optional: true,
                  cell: (r) => `${format.dateTime(r.at)} · ${r.by}`,
                },
                {
                  key: 'count',
                  header: t('history.count'),
                  cell: (r) => t('history.counts', { created: r.created, updated: r.updated }),
                },
                {
                  key: 'undo',
                  header: t('history.undo'),
                  cell: (r) =>
                    r.undoneAt ? (
                      <Badge>{t('history.undone')}</Badge>
                    ) : (
                      <Button variant="secondary" onClick={() => setAsked(r)}>
                        {t('history.undo')}
                      </Button>
                    ),
                },
              ]}
            />
          )
        }
      </QueryView>
      {asked && (
        <ConfirmDialog
          open
          title={t('history.confirm_title', { what: t(`import.kind.${asked.kind}`) })}
          body={t('history.confirm_body', { count: asked.created + asked.updated })}
          action={t('history.undo')}
          busy={undo.isPending}
          onClose={() => setAsked(null)}
          onConfirm={() =>
            undo.mutate(
              { params: { id: asked.id } },
              {
                onSuccess: () => {
                  toast('done', t('history.done'))
                  setAsked(null)
                },
                onError: (e) => {
                  toast('error', errorText(e))
                  setAsked(null)
                },
              },
            )
          }
        />
      )}
    </Card>
  )
}
