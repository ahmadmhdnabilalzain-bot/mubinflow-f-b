import { guestsApi } from '@mubinflow/contracts'
import { Star } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useParams } from 'react-router'
import { GuestPage } from '@/features/guests/guest-chrome'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'
import { Button, QueryView, TextArea, TextField, useErrorText } from '@/shared/ui'

export default function RatePage() {
  const t = useT('guests')
  const { lang } = useI18n()
  const errorText = useErrorText('guests')
  const { code = '' } = useParams()
  const info = useApi(guestsApi.joinInfo, { params: { code } })
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [phone, setPhone] = useState('')
  const [website, setWebsite] = useState('')
  const send = useAction(guestsApi.guestFeedback)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    send.mutate({
      params: { code },
      body: { rating, comment: comment || null, phone: phone || null, website },
    })
  }
  return (
    <GuestPage brand={info.data?.brand}>
      <QueryView query={info}>
        {(place) => (
          <>
            <p className="text-center text-ink-soft">
              {place.name} · {lang === 'ar' && place.branchAr ? place.branchAr : place.branch}
            </p>
            {send.data ? (
              <div className="grid gap-2 text-center" role="status">
                <h1 className="text-2xl font-semibold">{t('rate.thanks')}</h1>
                <p className="text-ink-soft">{t('rate.thanks_body')}</p>
              </div>
            ) : (
              <form onSubmit={submit} className="grid gap-4">
                <h1 className="text-center text-2xl font-semibold">{t('rate.title')}</h1>
                <fieldset className="flex justify-center gap-1">
                  <legend className="sr-only">{t('rate.title')}</legend>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={rating === n}
                      aria-label={t('rate.stars', { count: n })}
                      onClick={() => setRating(n)}
                      className="grid size-14 place-items-center rounded-control"
                    >
                      <Star
                        className={cx('size-10', n <= rating ? 'fill-brand text-brand' : 'text-ink-soft')}
                        aria-hidden
                      />
                    </button>
                  ))}
                </fieldset>
                <TextArea
                  label={t('rate.comment')}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
                <TextField
                  label={t('rate.phone')}
                  type="tel"
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <input
                  className="hidden"
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden
                  name="website"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
                {send.error && (
                  <p className="text-danger" role="alert">
                    {errorText(send.error)}
                  </p>
                )}
                <Button type="submit" size="lg" disabled={rating === 0} busy={send.isPending}>
                  {t('rate.submit')}
                </Button>
              </form>
            )}
          </>
        )}
      </QueryView>
    </GuestPage>
  )
}
