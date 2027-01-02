import { type Answer, insightsApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, LinkButton, QueryView, TextField } from '@/shared/ui'

const EXAMPLES = ['yesterday', 'best', 'vat'] as const

/** A question in words, in either language, answered from the reports. */
export function AskView() {
  const t = useT('insights')
  // The question box on the home page hands its question over in the address.
  const [search] = useSearchParams()
  const [text, setText] = useState(() => search.get('q') ?? '')
  const [question, setQuestion] = useState(() => search.get('q')?.trim() ?? '')
  const query = useApi(insightsApi.ask, { query: { q: question }, enabled: question.length >= 2 })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    setQuestion(text.trim())
  }
  return (
    <div className="grid gap-4 lg:max-w-2xl">
      <form className="flex flex-wrap items-end gap-2" onSubmit={submit} data-no-print>
        <div className="min-w-60 flex-1">
          <TextField label={t('ask.question')} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <Button type="submit" disabled={text.trim().length < 2}>
          {t('ask.button')}
        </Button>
      </form>
      <div className="flex flex-wrap gap-2" data-no-print>
        {EXAMPLES.map((example) => (
          <Button
            key={example}
            variant="secondary"
            onClick={() => {
              setText(t(`ask.example_${example}`))
              setQuestion(t(`ask.example_${example}`))
            }}
          >
            {t(`ask.example_${example}`)}
          </Button>
        ))}
      </div>
      {question.length >= 2 && <QueryView query={query}>{(answer) => <Reply answer={answer} />}</QueryView>}
    </div>
  )
}

function Reply({ answer }: { answer: Answer }) {
  const t = useT('insights')
  const format = useFormat()
  const localName = useLocalName()
  const value = (kind: Answer['figures'][number]['kind'], raw: number) => {
    if (kind === 'money') return format.money(raw)
    if (kind === 'percent') return format.percent(raw)
    return format.number(kind === 'qty' ? raw / 1_000 : raw)
  }
  if (!answer.report) {
    return (
      <p role="status" className="rounded-card border border-line bg-surface p-4">
        {t('ask.unknown')}
      </p>
    )
  }
  const about = [
    t(`report.${answer.report}`),
    answer.from === answer.to
      ? format.date(answer.from)
      : t('ask.period', { from: format.date(answer.from), to: format.date(answer.to) }),
    answer.branch ? localName(answer.branch) : t('ask.all_branches'),
    answer.dish ? localName(answer.dish) : null,
  ].filter(Boolean)
  const link = new URLSearchParams({
    from: answer.from,
    to: answer.to,
    ...(answer.branch ? { branchId: answer.branch.id } : {}),
  })
  return (
    <section role="status" className="grid gap-3 rounded-card border border-line bg-surface p-4">
      <p className="text-ink-soft">
        {t('ask.understood')} {about.join(' · ')}
      </p>
      {answer.assumedPeriod && <p className="text-sm text-ink-soft">{t('ask.assumed')}</p>}
      {answer.figures.length === 0 ? (
        <p>{t('report.empty')}</p>
      ) : (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {answer.figures.map((figure) => (
            <div key={figure.key}>
              <dt className="text-sm text-ink-soft">{t(`col.${figure.key}`)}</dt>
              <dd className="text-lg font-semibold num">{value(figure.kind, figure.value)}</dd>
            </div>
          ))}
        </dl>
      )}
      {answer.topColumn && answer.top.length > 0 && (
        <ol className="grid gap-1 border-t border-line pt-3">
          {answer.top.map((row) => {
            const name = row.code
              ? t(`code.${row.code}`)
              : localName({ name: row.name ?? '', nameAr: row.nameAr })
            return (
              <li key={`${row.code}${row.name}`} className="flex justify-between gap-3">
                <span>{name}</span>
                <span className="num">{value(answer.topColumn?.kind ?? 'count', row.value)}</span>
              </li>
            )
          })}
        </ol>
      )}
      <div>
        <LinkButton to={`/reports/${answer.report}?${link}`} variant="secondary">
          {t('ask.open')}
        </LinkButton>
      </div>
    </section>
  )
}
