import { type Feedback, guestsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, TextArea, useErrorText, useToast } from '@/shared/ui'

/** The answer to a public review: prepared, read and changed by a person, and published only on their word. */
export function ReviewReply({ feedback }: { feedback: Feedback }) {
  const t = useT('guests')
  const { can } = useSession()
  const toast = useToast()
  const errorText = useErrorText('guests')
  /** Null until somebody types: the prepared answer shows, and a newer one takes its place. */
  const [typed, setTyped] = useState<string | null>(null)
  const refreshes = [guestsApi.feedback]
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  const draft = useAction(guestsApi.draftReviewReply, {
    refreshes,
    onDone: () => {
      setTyped(null)
      toast('done', t('reviews.asked'))
    },
  })
  const approve = useAction(guestsApi.replyToReview, { refreshes })
  if (feedback.replyApprovedAt) {
    return (
      <div className="grid gap-1 rounded-control bg-sunken p-3">
        <p className="text-sm text-ink-soft">
          {t(
            feedback.replySentAt
              ? 'reviews.answered'
              : feedback.replyProblem
                ? 'reviews.failed'
                : 'reviews.sending',
            {
              name: feedback.replyBy ?? '',
            },
          )}
        </p>
        <p dir="auto" className="text-start">
          {feedback.replyText}
        </p>
      </div>
    )
  }
  if (!can('guests.marketing')) return null
  const text = typed ?? feedback.suggestion ?? ''
  return (
    <div className="grid gap-2 print:hidden">
      <TextArea
        label={t('reviews.reply')}
        dir="auto"
        value={text}
        onChange={(e) => setTyped(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          busy={approve.isPending}
          disabled={text.trim().length < 2}
          onClick={() => approve.mutate({ params: { id: feedback.id }, body: { text } }, failed)}
        >
          {t('reviews.approve')}
        </Button>
        <Button
          variant="secondary"
          busy={draft.isPending}
          onClick={() => draft.mutate({ params: { id: feedback.id } }, failed)}
        >
          {t('reviews.draft')}
        </Button>
      </div>
    </div>
  )
}
