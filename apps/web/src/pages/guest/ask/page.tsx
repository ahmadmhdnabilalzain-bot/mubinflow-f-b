import { complaintsApi, WHY_REASONS, type WhyReason } from '@mubinflow/contracts'
import { useState } from 'react'
import { useParams } from 'react-router'
import { GuestPage } from '@/features/guests/guest-chrome'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, QueryView, TextArea, useErrorText } from '@/shared/ui'

/** The one question a guest was asked, answered with one tap. */
export default function AskPage() {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const { token = '' } = useParams()
  const question = useApi(complaintsApi.question, { params: { token } })
  const send = useAction(complaintsApi.answer)
  const [comment, setComment] = useState('')
  const answer = (body: { answer: 'yes' | 'no' } | { why: WhyReason }) =>
    send.mutate({ params: { token }, body: { ...body, comment: comment || null } })
  return (
    <GuestPage brand={question.data?.brand}>
      <QueryView query={question}>
        {(asked) =>
          send.data || asked.answered ? (
            <div className="grid gap-2 text-center" role="status">
              <h1 className="text-2xl font-semibold">{t('ask.thanks')}</h1>
              <p className="text-ink-soft">{t('ask.thanks_body', { venue: asked.venue })}</p>
            </div>
          ) : (
            <div className="grid gap-4">
              <p className="text-center text-ink-soft">{asked.venue}</p>
              <h1 className="text-center text-2xl font-semibold">{t(`ask.${asked.kind}`)}</h1>
              <TextArea
                label={t('ask.comment')}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
              {send.error && (
                <p className="text-danger" role="alert">
                  {errorText(send.error)}
                </p>
              )}
              {asked.kind === 'complaint' ? (
                <>
                  <Button size="lg" busy={send.isPending} onClick={() => answer({ answer: 'yes' })}>
                    {t('ask.yes')}
                  </Button>
                  <Button
                    size="lg"
                    variant="secondary"
                    busy={send.isPending}
                    onClick={() => answer({ answer: 'no' })}
                  >
                    {t('ask.no')}
                  </Button>
                </>
              ) : (
                WHY_REASONS.map((why) => (
                  <Button
                    key={why}
                    size="lg"
                    variant="secondary"
                    busy={send.isPending}
                    onClick={() => answer({ why })}
                  >
                    {t(`why.${why}`)}
                  </Button>
                ))
              )}
            </div>
          )
        }
      </QueryView>
    </GuestPage>
  )
}
