import { type NoteLanguage, peopleApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, Card, TextField, useErrorText, useToast } from '@/shared/ui'

const STEPS = { printer: [1, 2, 3, 4, 5], signin: [1, 2, 3, 4] } as const

/** What is known of the printers, and the steps to go through before calling anybody. */
function Check({ topic }: { topic: keyof typeof STEPS }) {
  const t = useT('people')
  const printers = useApi(peopleApi.printerCheck, { enabled: topic === 'printer' })
  return (
    <div className="grid gap-2" data-testid="help-check">
      {topic === 'printer' && printers.data && (
        <p
          className={printers.data.venueComputer === 'offline' ? 'font-semibold text-danger' : 'font-medium'}
        >
          {t(`help.computer.${printers.data.venueComputer}`)}
          {printers.data.printers.length > 0 && ` · ${printers.data.printers.map((p) => p.name).join(', ')}`}
        </p>
      )}
      <ol className="grid list-decimal gap-2 ps-5">
        {STEPS[topic].map((n) => (
          <li key={n}>{t(`help.${topic}.s${n}`)}</li>
        ))}
      </ol>
    </div>
  )
}

function Answer({ id }: { id: string }) {
  const t = useT('people')
  const { lookup } = useI18n()
  const answer = useApi(peopleApi.helpAnswer, { params: { id }, live: ['ai'] })
  const data = answer.data
  if (!data || data.status === 'waiting' || data.status === 'working') {
    return <p role="status">{t('help.thinking')}</p>
  }
  if (data.status === 'failed') {
    return (
      <p role="alert" className="text-danger">
        {lookup('ai', `errors.${data.problem}`) ?? t('help.noAnswer')}
      </p>
    )
  }
  if (!data.answer) return <p>{t('help.notThere')}</p>
  return (
    <div className="grid gap-1" data-testid="help-answer">
      <p dir="auto" className="whitespace-pre-line text-lg">
        {data.answer}
      </p>
      <span className="text-sm text-ink-soft">{t('help.from', { titles: data.sources.join(', ') })}</span>
    </div>
  )
}

/** Help on the staff's own page. Closed until asked for. */
export function StaffHelp() {
  const t = useT('people')
  const toast = useToast()
  const errorText = useErrorText('people')
  const { reading } = useI18n()
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState('')
  const [topic, setTopic] = useState<keyof typeof STEPS | null>(null)
  const [asked, setAsked] = useState('')
  const found = useApi(peopleApi.findHelp, {
    query: { q: question },
    enabled: open && question.trim().length > 2,
    keepPrevious: true,
    live: ['people.procedures'],
  })
  const ask = useAction(peopleApi.askHelp, { onDone: (done) => setAsked(done.id) })
  if (!open) {
    return (
      <Button size="lg" variant="secondary" onClick={() => setOpen(true)}>
        {t('help.title')}
      </Button>
    )
  }
  return (
    <Card title={t('help.title')}>
      <div className="grid gap-3">
        <TextField
          label={t('help.question')}
          value={question}
          onChange={(e) => {
            setQuestion(e.target.value)
            setAsked('')
          }}
        />
        <div className="flex flex-wrap gap-2">
          {(['printer', 'signin'] as const).map((k) => (
            <Button
              key={k}
              size="lg"
              variant="secondary"
              aria-pressed={topic === k}
              onClick={() => setTopic(topic === k ? null : k)}
            >
              {t(`help.${k}.title`)}
            </Button>
          ))}
        </div>
        {topic && <Check topic={topic} />}
        {found.data && question.trim().length > 2 && (
          <>
            {found.data.found.length === 0 && <p>{t('help.nothing')}</p>}
            {found.data.found.map((p) => (
              <details key={p.id} className="rounded-control border border-line p-3">
                <summary className="min-h-8 cursor-pointer font-semibold">{p.title}</summary>
                <p dir="auto" className="mt-2 whitespace-pre-line">
                  {p.body}
                </p>
              </details>
            ))}
            {found.data.canAsk && (
              <Button
                size="lg"
                busy={ask.isPending}
                onClick={() =>
                  ask.mutate(
                    { body: { question, lang: reading as NoteLanguage } },
                    { onError: (e) => toast('error', errorText(e)) },
                  )
                }
              >
                {t('help.ask')}
              </Button>
            )}
          </>
        )}
        {asked && <Answer id={asked} />}
      </div>
    </Card>
  )
}
