import { CONSENT_WORDING, guestsApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { GuestPage } from '@/features/guests/guest-chrome'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { AddToWallet, Button, CheckboxField, QueryView, TextField, useErrorText, useToast } from '@/shared/ui'

export default function JoinPage() {
  const t = useT('guests')
  const { lang } = useI18n()
  const errorText = useErrorText('guests')
  const { code = '' } = useParams()
  const friend = useSearchParams()[0].get('friend') ?? undefined
  const format = useFormat()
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
      body: { name, phone, language: lang, channels: agree ? ['whatsapp', 'sms'] : [], website, friend },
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
                  <p className="text-ink-soft">
                    {t(agree ? 'join.confirm_body' : 'join.confirm_body_plain')}
                  </p>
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
                <p className="text-sm text-ink-soft">
                  {t(agree ? 'join.confirm_later' : 'join.confirm_later_plain')}
                </p>
              </form>
            ) : join.data ? (
              <div className="grid justify-items-center gap-3 rounded-card border border-line bg-surface p-6 text-center">
                <h1 className="text-2xl font-semibold">{t('join.done')}</h1>
                <p className="text-ink-soft">{t('join.done_body')}</p>
                <AddToWallet links={confirm.data?.wallet} file="member-card" />
                {confirm.data?.friendUrl && place.referral && (
                  <FriendLink url={confirm.data.friendUrl} fils={place.referral.referrerFils} />
                )}
              </div>
            ) : (
              <>
                <div className="text-center">
                  <h1 className="text-2xl font-semibold">{t('join.title')}</h1>
                  <p className="text-ink-soft">{t('join.intro')}</p>
                  {friend && place.referral && (
                    <p role="status" className="mt-2 rounded-card border border-info bg-info-soft p-3">
                      {t('join.invited', {
                        amount: format.money(place.referral.friendFils),
                        min: format.money(place.referral.minBillFils),
                      })}
                    </p>
                  )}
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
                </form>
              </>
            )}
          </>
        )}
      </QueryView>
    </GuestPage>
  )
}

/** The member's own link to pass on. */
function FriendLink({ url, fils }: { url: string; fils: number }) {
  const t = useT('guests')
  const format = useFormat()
  const toast = useToast()
  return (
    <div className="grid w-full gap-2 border-t border-line pt-3">
      <h2 className="font-semibold">{t('join.friend_title')}</h2>
      <p className="text-ink-soft">{t('join.friend_body', { amount: format.money(fils) })}</p>
      <p dir="ltr" className="break-all text-sm" data-testid="friend-link">
        {url}
      </p>
      <Button
        variant="secondary"
        onClick={() => navigator.clipboard?.writeText(url).then(() => toast('done', t('join.friend_copied')))}
      >
        {t('join.friend_copy')}
      </Button>
    </div>
  )
}
