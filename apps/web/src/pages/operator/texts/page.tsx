import { CHECKED_LANGUAGES, type CheckedLanguage, textsApi } from '@mubinflow/contracts'
import { useEffect, useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import english from '@/shared/i18n/en'
import { loadStaffTexts, STAFF_LANGUAGES } from '@/shared/i18n/staff-languages'
import {
  Badge,
  Button,
  ExportButton,
  PageHeader,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const PAGE = 100

interface Row {
  key: string
  english: string
  text: string
  checkedBy: string | null
}

const source = english as Record<string, Record<string, string>>
const nameOf = (code: CheckedLanguage) => STAFF_LANGUAGES.find((l) => l.code === code)?.name ?? code

export default function TextsPage() {
  const t = useT('operator')
  const toast = useToast()
  const errorText = useErrorText('operator')
  const [lang, setLang] = useState<CheckedLanguage>('hi')
  const [texts, setTexts] = useState<Record<string, Record<string, string>> | null>(null)
  const [only, setOnly] = useState<'unchecked' | 'all'>('unchecked')
  const [page, setPage] = useState(0)
  const [speaker, setSpeaker] = useState('')
  const checked = useApi(textsApi.checkedTexts, { params: { lang } })
  const refreshes = [textsApi.checkedTexts]
  const confirm = useAction(textsApi.confirmTexts, { refreshes })
  const take = useAction(textsApi.unconfirmTexts, { refreshes })
  const fail = (e: unknown) => toast('error', errorText(e))

  useEffect(() => {
    setTexts(null)
    setPage(0)
    let current = true
    void loadStaffTexts(lang).then((loaded) => current && setTexts(loaded))
    return () => {
      current = false
    }
  }, [lang])

  const confirmed = new Map(checked.data?.map((c) => [c.key, c]))
  const rows: Row[] = Object.entries(texts ?? {}).flatMap(([namespace, table]) =>
    Object.entries(table).map(([name, text]) => {
      const key = `${namespace}:${name}`
      const en = source[namespace]?.[name] ?? ''
      const found = confirmed.get(key)
      // A changed text, or changed English, has not been read by anybody.
      const still = found && found.text === text && found.english === en
      return { key, english: en, text, checkedBy: still ? found.checkedBy : null }
    }),
  )
  const shown = rows.filter((r) => only === 'all' || !r.checkedBy)
  const here = shown.slice(page * PAGE, (page + 1) * PAGE)
  const confirmRows = (items: Row[]) =>
    confirm.mutate(
      {
        params: { lang },
        body: {
          checkedBy: speaker,
          items: items.map(({ key, text, english }) => ({ key, text, english })),
        },
      },
      { onError: fail },
    )
  return (
    <>
      <PageHeader
        title={t('texts.title')}
        intro={t('texts.intro')}
        actions={
          <ExportButton
            fileName={`staff-texts-${lang}`}
            rows={rows}
            columns={[
              { header: t('texts.key'), value: (r) => r.key },
              { header: t('texts.english'), value: (r) => r.english },
              { header: nameOf(lang), value: (r) => r.text },
              { header: t('texts.status'), value: (r) => r.checkedBy ?? t('texts.machine') },
            ]}
          />
        }
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <SelectField
          label={t('texts.language')}
          options={CHECKED_LANGUAGES.map((l) => ({ value: l, label: nameOf(l) }))}
          value={lang}
          onChange={(e) => setLang(e.target.value as CheckedLanguage)}
        />
        <SelectField
          label={t('texts.show')}
          options={[
            { value: 'unchecked', label: t('texts.unchecked') },
            { value: 'all', label: t('texts.all') },
          ]}
          value={only}
          onChange={(e) => {
            setOnly(e.target.value as 'all')
            setPage(0)
          }}
        />
        <TextField label={t('texts.speaker')} value={speaker} onChange={(e) => setSpeaker(e.target.value)} />
      </div>
      <p className="mb-3 font-medium" role="status">
        {t('texts.count', { checked: rows.filter((r) => r.checkedBy).length, total: rows.length })}
      </p>
      <Table
        caption={t('texts.title')}
        rows={here}
        rowKey={(r) => r.key}
        columns={[
          { key: 'english', header: t('texts.english'), cell: (r) => r.english },
          {
            key: 'text',
            header: nameOf(lang),
            cell: (r) => (
              <span lang={lang} dir="auto">
                {r.text}
              </span>
            ),
          },
          {
            key: 'status',
            header: t('texts.status'),
            cell: (r) =>
              r.checkedBy ? (
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone="good">{t('texts.by', { name: r.checkedBy })}</Badge>
                  <Button
                    size="sm"
                    variant="quiet"
                    onClick={() =>
                      take.mutate({ params: { lang }, body: { keys: [r.key] } }, { onError: fail })
                    }
                  >
                    {t('texts.takeBack')}
                  </Button>
                </span>
              ) : (
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone="warn">{t('texts.machine')}</Badge>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={speaker.trim().length < 2}
                    onClick={() => confirmRows([r])}
                  >
                    {t('texts.confirm')}
                  </Button>
                </span>
              ),
          },
        ]}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>
          {t('texts.previous')}
        </Button>
        <Button
          variant="secondary"
          disabled={(page + 1) * PAGE >= shown.length}
          onClick={() => setPage(page + 1)}
        >
          {t('texts.next')}
        </Button>
      </div>
    </>
  )
}
