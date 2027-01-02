import { type EntryQuestion, ledgerApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, EmptyState, QueryView, ShownOf, TextField, useErrorText, useToast } from '@/shared/ui'
import { useMemoText } from './common.tsx'

/** As many as the endpoint gives at once. */
const ALL = 100_000

/** A question about one entry, asked from the journal. */
export function AskAboutEntry({ entryId }: { entryId: string }) {
  const t = useT('ledger')
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const [question, setQuestion] = useState('')
  const ask = useAction(ledgerApi.askAboutEntry, {
    refreshes: [ledgerApi.entryQuestions],
    onDone: () => {
      setQuestion('')
      toast('done', t('questions.sent'))
    },
  })
  const send = (e: FormEvent) => {
    e.preventDefault()
    ask.mutate(
      { params: { id: entryId }, body: { question } },
      { onError: (error) => toast('error', errorText(error)) },
    )
  }
  return (
    <form onSubmit={send} className="grid gap-2">
      <TextField
        label={t('questions.ask')}
        value={question}
        maxLength={500}
        onChange={(e) => setQuestion(e.target.value)}
      />
      <div>
        <Button type="submit" variant="secondary" size="sm" busy={ask.isPending} disabled={!question.trim()}>
          {t('questions.send')}
        </Button>
      </div>
    </form>
  )
}

export function Questions() {
  const t = useT('ledger')
  const [limit, setLimit] = useState<number>()
  const query = useApi(ledgerApi.entryQuestions, {
    query: limit ? { limit } : {},
    live: ['ledger'],
    keepPrevious: true,
  })
  return (
    <QueryView query={query}>
      {({ items: questions, total }) =>
        questions.length === 0 ? (
          <EmptyState title={t('questions.empty')} body={t('questions.empty_body')} />
        ) : (
          <div className="grid gap-3">
            <ul className="grid gap-3">
              {questions.map((q) => (
                <Question key={q.id} question={q} />
              ))}
            </ul>
            <ShownOf shown={questions.length} total={total} onAll={() => setLimit(ALL)} />
          </div>
        )
      }
    </QueryView>
  )
}

function Question({ question }: { question: EntryQuestion }) {
  const t = useT('ledger')
  const format = useFormat()
  const memo = useMemoText()
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const { can } = useSession()
  const [answer, setAnswer] = useState('')
  const save = useAction(ledgerApi.answerQuestion, {
    refreshes: [ledgerApi.entryQuestions],
    onDone: () => setAnswer(''),
  })
  const send = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(
      { params: { id: question.id }, body: { answer } },
      { onError: (error) => toast('error', errorText(error)) },
    )
  }
  const by = (who: string | null, at: string) =>
    t('year.change_by', { who: who ?? t('year.change_system'), when: format.dateTime(at) })
  return (
    <li className="grid gap-2 rounded-card border border-line bg-surface p-4">
      <p className="flex justify-between gap-3 text-sm text-ink-soft">
        <span>
          {format.date(question.entry.date)} {memo(question.entry)}
        </span>
        <bdi className="num">{format.money(question.entry.totalFils)}</bdi>
      </p>
      <p className="font-medium">{question.question}</p>
      <p className="text-sm text-ink-soft">{by(question.askedBy, question.askedAt)}</p>
      {question.answers.map((a) => (
        <div key={a.at} className="border-line border-s-2 ps-3">
          <p>{a.answer}</p>
          <p className="text-sm text-ink-soft">{by(a.by, a.at)}</p>
        </div>
      ))}
      {can('ledger.manage') && (
        <form onSubmit={send} className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1">
            <TextField
              label={t('questions.answer')}
              value={answer}
              maxLength={1000}
              onChange={(e) => setAnswer(e.target.value)}
            />
          </div>
          <Button type="submit" variant="secondary" busy={save.isPending} disabled={!answer.trim()}>
            {t('questions.reply')}
          </Button>
        </form>
      )}
    </li>
  )
}
