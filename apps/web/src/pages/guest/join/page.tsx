import { CONSENT_WORDING, guestsApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { Link, useParams } from 'react-router'
import { GuestPage } from '@/features/guests/guest-chrome'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, CheckboxField, QueryView, TextField, useErrorText } from '@/shared/ui'

export default function JoinPage() {
  const t = useT('guests')
  const { lang } = useI18n()
  const errorText = useErrorText('guests')
  const { code = '' } = useParams()
  const info = useApi(guestsApi.joinInfo, { params: { code } })
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [website, setWebsite] = useState('')
  const [agree, setAgree] = useState(false)
  const join = useAction(guestsApi.join)
  const confirm = useAction(guestsApi.confirmJoin)
  const [entered, setEntered] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    join.mutate({
      params: { code },
      body: { name, phone, language: lang, channels: agree ? ['whatsapp', 'sms'] : [], website },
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
            {join.data?.confirm && !confirm.data?.confirmed ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  confirm.mutate({ params: { code }, body: { phone, code: entered } })
                }}
                className="grid gap-4"
              >
                <div className="text-center">
                  <h1 className="text-2xl font-semibold">{t('join.confirm_title')}</h1>
                  <p className="text-ink-soft">{t('join.confirm_body')}</p>
                </div>
                <TextField
                  label={t('join.code')}
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  dir="ltr"
                  maxLength={6}
                  value={entered}
                  onChange={(e) => setEntered(e.target.value.replace(/\D/g, ''))}
                  error={
                    confirm.error
                      ? errorText(confirm.error)
                      : confirm.data && !confirm.data.confirmed
                        ? t('join.code_wrong')
                        : undefined
                  }
                />
                <Button type="submit" size="lg" busy={confirm.isPending} disabled={entered.length !== 6}>
                  {t('join.confirm')}
                </Button>
                <p className="text-sm text-ink-soft">{t('join.confirm_later')}</p>
              </form>
            ) : join.data ? (
              <div className="grid justify-items-center gap-3 rounded-card border border-line bg-surface p-6 text-center">
                <h1 className="text-2xl font-semibold">{t('join.done')}</h1>
                <p className="text-ink-soft">{t('join.done_body')}</p>
              </div>
            ) : (
              <>
                <div className="text-center">
                  <h1 className="text-2xl font-semibold">{t('join.title')}</h1>
                  <p className="text-ink-soft">{t('join.intro')}</p>
                </div>
                <form onSubmit={submit} className="grid gap-4">
                  <TextField
                    label={t('join.name')}
                    required
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <TextField
                    label={t('join.phone')}
                    required
                    type="tel"
                    dir="ltr"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                  {/* People never see this box. Robots fill it in. */}
                  <input
                    className="hidden"
                    tabIndex={-1}
                    autoComplete="off"
                    aria-hidden
                    name="website"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                  />
                  <CheckboxField
                    label={CONSENT_WORDING.marketing[lang]}
                    checked={agree}
                    onChange={setAgree}
                  />
                  {join.error && (
                    <p className="text-danger" role="alert">
                      {errorText(join.error)}
                    </p>
                  )}
                  <Button type="submit" size="lg" busy={join.isPending}>
                    {t('join.submit')}
                  </Button>
                  <p className="text-sm text-ink-soft">{t('join.privacy')}</p>
                  <Link to={`/my-data/${code}`} className="text-sm underline">
                    {t('join.my_data')}
                  </Link>
                </form>
              </>
            )}
          </>
        )}
      </QueryView>
    </GuestPage>
  )
}
