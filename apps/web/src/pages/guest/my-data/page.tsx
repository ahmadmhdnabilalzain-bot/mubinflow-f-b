import { guestsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useParams } from 'react-router'
import { GuestPage } from '@/features/guests/guest-chrome'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, QueryView, TextField, useErrorText } from '@/shared/ui'

/** Hands the guest their record as a file. */
function download(record: Record<string, unknown>) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'my-data.json'
  link.click()
  URL.revokeObjectURL(url)
}

export default function MyDataPage() {
  const t = useT('guests')
  const { lang } = useI18n()
  const errorText = useErrorText('guests')
  const { code = '' } = useParams()
  const info = useApi(guestsApi.joinInfo, { params: { code } })
  const [phone, setPhone] = useState('')
  const [entered, setEntered] = useState('')
  const ask = useAction(guestsApi.myDataCode)
  const act = useAction(guestsApi.myData)
  const run = (action: 'export' | 'erase') =>
    act.mutate(
      { params: { code }, body: { phone, code: entered, action } },
      {
        onSuccess: (result) => {
          if (result.record) download(result.record)
        },
      },
    )
  const error = ask.error ?? act.error
  return (
    <GuestPage brand={info.data?.brand}>
      <QueryView query={info}>
        {(place) => (
          <div className="grid gap-4">
            <div className="text-center">
              <h1 className="text-2xl font-semibold">{t('mine.title')}</h1>
              <p className="text-ink-soft">{place.name}</p>
            </div>
            {act.data?.done ? (
              <p role="status" className="text-center">
                {t(act.data.record ? 'mine.exported' : 'mine.erased')}
              </p>
            ) : ask.data && !ask.data.confirm ? (
              <p role="status" className="text-center">
                {t('mine.ask_the_team')}
              </p>
            ) : ask.data ? (
              <form className="grid gap-4" onSubmit={(e) => e.preventDefault()}>
                <TextField
                  label={t('join.code')}
                  hint={t('mine.code_hint')}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  dir="ltr"
                  maxLength={6}
                  value={entered}
                  onChange={(e) => setEntered(e.target.value.replace(/\D/g, ''))}
                  error={act.data && !act.data.done ? t('mine.not_done') : undefined}
                />
                <Button
                  size="lg"
                  busy={act.isPending}
                  disabled={entered.length !== 6}
                  onClick={() => run('export')}
                >
                  {t('mine.export')}
                </Button>
                <Button
                  size="lg"
                  variant="secondary"
                  busy={act.isPending}
                  disabled={entered.length !== 6}
                  onClick={() => run('erase')}
                >
                  {t('mine.erase')}
                </Button>
                <p className="text-sm text-ink-soft">{t('mine.erase_hint')}</p>
              </form>
            ) : (
              <form
                className="grid gap-4"
                onSubmit={(e) => {
                  e.preventDefault()
                  ask.mutate({ params: { code }, body: { phone, language: lang } })
                }}
              >
                <p className="text-ink-soft">{t('mine.intro')}</p>
                <TextField
                  label={t('join.phone')}
                  required
                  type="tel"
                  dir="ltr"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <Button type="submit" size="lg" busy={ask.isPending}>
                  {t('mine.send_code')}
                </Button>
              </form>
            )}
            {error && (
              <p className="text-danger" role="alert">
                {errorText(error)}
              </p>
            )}
          </div>
        )}
      </QueryView>
    </GuestPage>
  )
}
