import { PULSE_ANSWERS, peopleApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { today } from '@/features/people/common'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, QueryView, useErrorText } from '@/shared/ui'

/**
 * Three buttons, one tap. That this person has answered today is remembered on this device only: the server would need
 * their name to know it.
 */
export function PulseTap() {
  const t = useT('people')
  const errorText = useErrorText('people')
  const { me } = useSession()
  const key = `mf.pulse.${me.user.id}`
  const [done, setDone] = useState(() => localStorage.getItem(key) === today())
  const answer = useAction(peopleApi.answerPulse, {
    onDone: () => {
      localStorage.setItem(key, today())
      setDone(true)
    },
  })
  return (
    <Card title={t('pulse.title')}>
      {done ? (
        <p role="status">{t('pulse.thanks')}</p>
      ) : (
        <div className="grid gap-3">
          <p className="text-sm text-ink-soft">{t('pulse.noName')}</p>
          <div className="grid grid-cols-3 gap-2">
            {PULSE_ANSWERS.map((a) => (
              <Button
                key={a}
                size="lg"
                variant="secondary"
                busy={answer.isPending && answer.variables?.body?.answer === a}
                disabled={answer.isPending}
                onClick={() => answer.mutate({ body: { answer: a } })}
              >
                {t(`pulse.${a}`)}
              </Button>
            ))}
          </div>
          {answer.error && (
            <p role="alert" className="text-danger">
              {errorText(answer.error)}
            </p>
          )}
        </div>
      )}
    </Card>
  )
}

/** For the manager: finished weeks, and nothing about a week with too few answers to hide in. */
export function PulseWeeks() {
  const t = useT('people')
  const format = useFormat()
  const pulse = useApi(peopleApi.pulse)
  return (
    <div className="mb-4 print:hidden">
      <Card title={t('pulse.managerTitle')}>
        <p className="mb-2 text-sm text-ink-soft">{t('pulse.managerIntro')}</p>
        <QueryView query={pulse}>
          {({ weeks }) => (
            <ul className="grid gap-1">
              {weeks.slice(0, 4).map((w) => (
                <li key={w.week} className="flex flex-wrap justify-between gap-2 border-line border-t pt-1">
                  <span className="font-medium">{t('pulse.week', { date: format.date(w.week) })}</span>
                  <span data-testid="pulse-week">
                    {w.answers ? t('pulse.line', w.answers) : t('pulse.few')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </QueryView>
      </Card>
    </div>
  )
}
