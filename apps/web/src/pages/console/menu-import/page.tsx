import { catalogApi, IMPORT_FIELDS, type ImportField } from '@mubinflow/contracts'
import { readMenuText } from '@mubinflow/core'
import { ChevronLeft } from 'lucide-react'
import { useId, useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { columnLabel, guessColumns } from '@/features/catalog/columns'
import { MenuReadingCard } from '@/features/catalog/menu-reading'
import { WaitingDishes } from '@/features/catalog/waiting-dishes.tsx'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { readSheetFile } from '@/shared/lib/spreadsheet'
import { Badge, Button, Card, PageHeader, SelectField, Table, TextArea, useErrorText } from '@/shared/ui'

type Columns = Partial<Record<ImportField, number>>

export default function MenuImportPage() {
  const t = useT('catalog')
  const format = useFormat()
  const { lang } = useI18n()
  const localName = useLocalName()
  const errorText = useErrorText('catalog')
  const fileId = useId()
  const { me } = useSession()
  const menus = useApi(catalogApi.listMenus)
  const [brandId, setBrandId] = useState(me.brands[0]?.id ?? '')
  const [menuId, setMenuId] = useState('')
  const [sheet, setSheet] = useState<string[][] | null>(null)
  const [columns, setColumns] = useState<Columns>({})
  const [broken, setBroken] = useState(false)
  const run = useAction(catalogApi.importItems, {
    refreshes: [catalogApi.listItems, catalogApi.listMenus, catalogApi.getMenu],
  })

  const [pasted, setPasted] = useState('')
  // Text copied out of a PDF, or read off a photo by the phone, becomes the same rows a file would.
  const readPasted = () => {
    run.reset()
    const dishes = readMenuText(pasted)
    const fields = ['section', 'name', 'nameAr', 'description', 'price'] as const
    const read = [[...fields], ...dishes.map((d) => fields.map((f) => d[f]))]
    setSheet(read)
    setColumns(guessColumns(read[0] ?? []))
    setBroken(dishes.length === 0)
  }

  const headings = sheet?.[0] ?? []
  const rows = (sheet?.slice(1) ?? []).map((row) =>
    Object.fromEntries(Object.entries(columns).map(([field, i]) => [field, row[i] ?? ''])),
  )
  const request = (apply: boolean) => ({ body: { brandId, menuId: menuId || null, apply, rows } })
  const choose = async (file: File | undefined) => {
    if (!file) return
    run.reset()
    try {
      const read = await readSheetFile(file)
      setSheet(read)
      setColumns(guessColumns(read[0] ?? []))
      setBroken(read.length < 2)
    } catch {
      setSheet(null)
      setBroken(true)
    }
  }
  const result = run.data
  const good = result?.rows.filter((r) => r.action !== 'skip').length ?? 0
  const bad = result ? result.rows.length - good : 0

  return (
    <>
      <Link
        to="/menu/items"
        className="mb-3 inline-flex items-center gap-1 text-sm text-ink-soft hover:underline"
      >
        <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden />
        {t('items.title')}
      </Link>
      <PageHeader title={t('import.title')} intro={t('import.intro')} />
      <div className="grid gap-5">
        <WaitingDishes />
        <Card title={t('import.file_step')}>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
            <div className="grid min-w-0 content-start gap-1.5">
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
            <SelectField
              label={t('import.menu')}
              hint={t('import.menu_hint')}
              placeholder={t('import.no_menu')}
              options={(menus.data ?? [])
                .filter((m) => m.brandId === brandId && m.status !== 'archived')
                .map((m) => ({ value: m.id, label: localName(m) }))}
              value={menuId}
              onChange={(e) => {
                setMenuId(e.target.value)
                run.reset()
              }}
            />
            {me.brands.length > 1 && (
              <SelectField
                label={t('field.brand')}
                options={me.brands.map((b) => ({ value: b.id, label: localName(b) }))}
                value={brandId}
                onChange={(e) => {
                  setBrandId(e.target.value)
                  setMenuId('')
                  run.reset()
                }}
              />
            )}
          </div>
          <div className="mt-4 grid gap-2">
            <TextArea
              label={t('import.paste')}
              hint={t('import.paste_hint')}
              rows={5}
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
            />
            <Button
              variant="secondary"
              className="justify-self-start"
              disabled={!pasted.trim()}
              onClick={readPasted}
            >
              {t('import.read_text')}
            </Button>
          </div>
          {broken && (
            <p role="alert" className="mt-3 text-danger">
              {t('import.unreadable')}
            </p>
          )}
        </Card>
        <MenuReadingCard brandId={brandId} menuId={menuId} />
        {sheet && rows.length > 0 && (
          <Card title={t('import.match_step')}>
            <p className="mb-4 text-ink-soft">{t('import.match_hint', { count: rows.length })}</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {IMPORT_FIELDS.map((field) => (
                <SelectField
                  key={field}
                  label={columnLabel(field, lang)}
                  placeholder={t('import.not_in_file')}
                  options={headings.map((h, i) => ({ value: String(i), label: h || `${i + 1}` }))}
                  value={columns[field] === undefined ? '' : String(columns[field])}
                  onChange={(e) => {
                    const next = { ...columns }
                    if (e.target.value === '') delete next[field]
                    else next[field] = Number(e.target.value)
                    setColumns(next)
                    run.reset()
                  }}
                />
              ))}
            </div>
            <Button
              className="mt-4"
              busy={run.isPending}
              disabled={Object.keys(columns).length === 0}
              onClick={() => run.mutate(request(false))}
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
              <Button
                className="justify-self-start"
                busy={run.isPending}
                onClick={() => run.mutate(request(true))}
              >
                {t('import.apply', { count: good })}
              </Button>
            )}
            <Table
              caption={t('import.title')}
              rows={[...result.rows].sort((a, b) => b.problems.length - a.problems.length || a.row - b.row)}
              rowKey={(r) => String(r.row)}
              columns={[
                { key: 'row', header: t('import.row'), cell: (r) => r.row + 1 },
                { key: 'name', header: t('field.item'), cell: (r) => r.name },
                {
                  key: 'price',
                  header: t('import.price'),
                  align: 'end',
                  cell: (r) => (r.priceFils === undefined ? '' : format.money(r.priceFils)),
                },
                {
                  key: 'action',
                  header: t('import.what'),
                  cell: (r) => (
                    <Badge tone={r.action === 'skip' || r.waiting ? 'warn' : 'good'}>
                      {t(r.waiting ? 'waiting.row' : `import.action.${r.action}`)}
                    </Badge>
                  ),
                },
                {
                  key: 'problems',
                  header: t('import.problems'),
                  cell: (r) =>
                    r.problems
                      .map((p) => {
                        const text = p.code.startsWith('publish_')
                          ? t(`check.${p.code.slice(8)}`, { date: '' })
                          : t(`import.problem.${p.code}`)
                        return p.field ? `${columnLabel(p.field, lang)}: ${text}` : text
                      })
                      .join(' · '),
                },
              ]}
            />
          </section>
        )}
      </div>
    </>
  )
}
