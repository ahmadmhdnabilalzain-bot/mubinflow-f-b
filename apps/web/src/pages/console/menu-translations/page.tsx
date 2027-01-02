import {
  catalogApi,
  MENU_LANGUAGES,
  type MenuLanguage,
  type TranslationInput,
  type TranslationRow,
} from '@mubinflow/contracts'
import { Upload } from 'lucide-react'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { readSheetFile } from '@/shared/lib/spreadsheet'
import {
  Badge,
  Button,
  Card,
  ChipGroup,
  EmptyState,
  ExportButton,
  PageHeader,
  QueryView,
  SelectField,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { ImportDialog } from './import-dialog.tsx'

const LANGUAGES = Object.keys(MENU_LANGUAGES) as MenuLanguage[]
const keyOf = (row: { kind: string; id: string }) => `${row.kind}:${row.id}`

export default function TranslationsPage() {
  const t = useT('catalog')
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const settings = useApi(catalogApi.translationSettings, { live: ['catalog'] })
  const [lang, setLang] = useState<MenuLanguage>('ru')
  const save = useAction(catalogApi.saveTranslationSettings, {
    refreshes: [catalogApi.translationSettings],
  })
  const onError = (e: unknown) => toast('error', errorText(e))
  return (
    <>
      <PageHeader title={t('translations.title')} intro={t('translations.intro')} />
      <div className="grid gap-6">
        <QueryView query={settings}>
          {(current) => (
            <Card>
              <div className="grid gap-4">
                <ChipGroup
                  label={t('translations.offered')}
                  options={LANGUAGES.map((l) => ({ value: l, label: MENU_LANGUAGES[l] }))}
                  value={current.languages}
                  onChange={(languages) =>
                    save.mutate({ body: { languages: languages as MenuLanguage[] } }, { onError })
                  }
                />
                <SelectField
                  label={t('translations.work_on')}
                  options={LANGUAGES.map((l) => ({ value: l, label: MENU_LANGUAGES[l] }))}
                  value={lang}
                  onChange={(e) => setLang(e.target.value as MenuLanguage)}
                />
              </div>
            </Card>
          )}
        </QueryView>
        <Texts key={lang} lang={lang} canDraft={settings.data?.canDraft ?? false} />
      </div>
    </>
  )
}

/** What the language model is doing with the texts it was given. */
function Drafting({ id }: { id: string }) {
  const t = useT('catalog')
  const { lookup } = useI18n()
  const job = useApi(catalogApi.translationJob, { params: { id }, live: ['ai'] })
  if (!job.data) return null
  const { status, problem, drafted, refused } = job.data
  if (status === 'failed') {
    return (
      <p role="alert" className="text-danger">
        {lookup('ai', `errors.${problem}`) ?? lookup('ai', 'errors.failed')}
      </p>
    )
  }
  return (
    <p role="status">
      {status === 'done'
        ? `${t('translations.drafted', { count: drafted })}${refused ? ` ${t('translations.left_out', { count: refused })}` : ''}`
        : t('translations.drafting')}
    </p>
  )
}

function Texts({ lang, canDraft }: { lang: MenuLanguage; canDraft: boolean }) {
  const t = useT('catalog')
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const texts = useApi(catalogApi.translations, { query: { lang }, live: ['catalog'] })
  const refreshes = [catalogApi.translations]
  const onError = (e: unknown) => toast('error', errorText(e))
  const [edits, setEdits] = useState<Record<string, { name: string; description: string }>>({})
  const [sheet, setSheet] = useState<string[][] | null>(null)
  const keep = useAction(catalogApi.saveTranslations, {
    refreshes,
    onDone: () => {
      setEdits({})
      setSheet(null)
      toast('done', t('common:saved'))
    },
  })
  const [jobId, setJobId] = useState('')
  const draft = useAction(catalogApi.draftTranslations, {
    refreshes,
    onDone: (done) => setJobId(done.jobId ?? ''),
  })
  const approve = useAction(catalogApi.approveTranslations, { refreshes })

  const typedFor = (row: TranslationRow) =>
    edits[keyOf(row)] ?? { name: row.text?.name ?? '', description: row.text?.description ?? '' }
  const changed = (rows: TranslationRow[]): TranslationInput[] =>
    rows.flatMap((row) => {
      const edit = edits[keyOf(row)]
      return edit?.name.trim()
        ? [{ kind: row.kind, id: row.id, name: edit.name, description: edit.description || null }]
        : []
    })

  return (
    <QueryView query={texts}>
      {(rows) => {
        if (rows.length === 0) {
          return <EmptyState title={t('translations.empty')} body={t('translations.empty_body')} />
        }
        const drafts = rows.filter((r) => r.status === 'draft')
        const dirty = changed(rows)
        return (
          <div className="grid gap-4">
            {jobId && <Drafting id={jobId} />}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                busy={keep.isPending}
                disabled={dirty.length === 0}
                onClick={() => keep.mutate({ body: { lang, origin: 'typed', rows: dirty } }, { onError })}
              >
                {t('common:save')}
              </Button>
              <Button
                variant="secondary"
                busy={approve.isPending}
                // What is approved is what was read, so unsaved typing is saved first.
                disabled={drafts.length === 0 || dirty.length > 0}
                onClick={() =>
                  approve.mutate(
                    {
                      body: {
                        lang,
                        rows: drafts.map((r) => ({ kind: r.kind, id: r.id, name: r.text?.name ?? '' })),
                      },
                    },
                    { onError },
                  )
                }
              >
                {t('translations.approve', { count: drafts.length })}
              </Button>
              {canDraft && (
                <Button
                  variant="secondary"
                  busy={draft.isPending}
                  onClick={() => draft.mutate({ body: { lang } }, { onError })}
                >
                  {t('translations.draft')}
                </Button>
              )}
              <ExportButton
                fileName={`menu-${lang}`}
                rows={rows}
                columns={[
                  { header: 'Key', value: keyOf },
                  { header: 'English', value: (r) => r.name },
                  { header: 'English description', value: (r) => r.description ?? '' },
                  { header: 'Translation', value: (r) => r.text?.name ?? '' },
                  { header: 'Translated description', value: (r) => r.text?.description ?? '' },
                ]}
              />
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control border border-line bg-surface px-3 font-medium focus-within:outline-3 focus-within:outline-brand hover:bg-sunken">
                <Upload className="size-4" aria-hidden />
                {t('translations.import')}
                <input
                  type="file"
                  accept=".csv,.xlsx"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) readSheetFile(file).then(setSheet, onError)
                  }}
                />
              </label>
            </div>
            <ul className="grid gap-3">
              {rows.map((row) => {
                const value = typedFor(row)
                const change = (more: Partial<typeof value>) =>
                  setEdits({ ...edits, [keyOf(row)]: { ...value, ...more } })
                return (
                  <li key={keyOf(row)} className="grid gap-2 rounded-card border border-line bg-surface p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold" dir="ltr">
                          {row.name}
                        </p>
                        {row.description && (
                          <p className="text-sm text-ink-soft" dir="ltr">
                            {row.description}
                          </p>
                        )}
                        <p className="text-sm text-ink-soft">
                          {t(`translations.kind.${row.kind}`)}
                          {row.origin === 'machine' && ` · ${t('translations.by_machine')}`}
                        </p>
                      </div>
                      <Badge
                        tone={
                          row.status === 'approved' ? 'good' : row.status === 'missing' ? 'neutral' : 'warn'
                        }
                      >
                        {t(`translations.status.${row.status}`)}
                      </Badge>
                    </div>
                    <TextField
                      label={t('translations.name_of', { name: row.name })}
                      dir="auto"
                      lang={lang}
                      value={value.name}
                      onChange={(e) => change({ name: e.target.value })}
                    />
                    {row.description && (
                      <TextArea
                        label={t('translations.description_of', { name: row.name })}
                        dir="auto"
                        lang={lang}
                        value={value.description}
                        onChange={(e) => change({ description: e.target.value })}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
            {sheet && (
              <ImportDialog
                sheet={sheet}
                rows={rows}
                busy={keep.isPending}
                onClose={() => setSheet(null)}
                onImport={(imported) =>
                  keep.mutate({ body: { lang, origin: 'imported', rows: imported } }, { onError })
                }
              />
            )}
          </div>
        )
      }}
    </QueryView>
  )
}
