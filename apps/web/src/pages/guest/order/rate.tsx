import type { GuestRating } from '@mubinflow/contracts'
import { useState } from 'react'
import { problemText, useText } from './text.ts'
import { Button, cx, Field, Problem } from './ui.tsx'

/** "How was it?": stars, and a word if they like. A poor answer reaches the manager at once. */
export function Rate({
  ask,
  onSend,
}: {
  /** Still unanswered. The thanks stays after that has changed. */
  ask: boolean
  onSend: (answer: GuestRating) => Promise<{ reviewUrl: string | null }>
}) {
  const x = useText()
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [done, setDone] = useState(false)
  const [review, setReview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const send = async () => {
    setBusy(true)
    setError(null)
    try {
      const answer = await onSend({ rating, ...(comment.trim() ? { comment: comment.trim() } : {}) })
      setReview(answer.reviewUrl)
      setDone(true)
    } catch (e) {
      setError(e)
    }
    setBusy(false)
  }
  if (done) {
    return (
      <div role="status" className="grid gap-2 rounded-control bg-brand-soft p-3 font-semibold print:hidden">
        <p>{x.t('rate.thanks')}</p>
        {review && (
          <a className="underline" href={review} target="_blank" rel="noreferrer">
            {x.t('rate.public')}
          </a>
        )}
      </div>
    )
  }
  if (!ask) return null
  return (
    <section className="grid gap-2 rounded-card border border-line bg-surface p-3 print:hidden">
      <h2 className="text-center text-lg font-semibold">{x.t('rate.title')}</h2>
      <div className="flex justify-center">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={rating === n}
            aria-label={x.t('rate.stars', { count: n })}
            onClick={() => setRating(n)}
            className={cx(
              'min-h-12 min-w-12 rounded-control text-4xl leading-none',
              n <= rating ? 'text-brand' : 'text-ink-soft',
            )}
          >
            <span aria-hidden>{n <= rating ? '★' : '☆'}</span>
          </button>
        ))}
      </div>
      {rating > 0 && (
        <>
          <Field area label={x.t('rate.comment')} value={comment} onChange={setComment} maxLength={500} />
          <Button wide disabled={busy} onClick={send}>
            {x.t('rate.send')}
          </Button>
        </>
      )}
      <Problem>{error ? problemText(x, error) : null}</Problem>
    </section>
  )
}
