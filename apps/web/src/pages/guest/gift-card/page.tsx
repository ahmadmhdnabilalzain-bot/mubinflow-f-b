import { type GiftPage, giftPublicApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { Code } from '@/features/payments/code.tsx'
import { GuestShell } from '@/features/reservations/guest-shell'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { sendingDone, sendingKey } from '@/shared/lib/sending-key.ts'
import {
  AddToWallet,
  BrandArea,
  Button,
  EmptyState,
  Loading,
  MoneyField,
  TextField,
  useErrorText,
} from '@/shared/ui'

export default function GiftCardPage() {
  const { branchId = '' } = useParams()
  const order = useSearchParams()[0].get('order')
  return (
    <GuestShell>{order ? <Status branchId={branchId} id={order} /> : <Buy branchId={branchId} />}</GuestShell>
  )
}

/** Back from the payment page. The money is confirmed by the payment company, which can take a moment. */
function Status({ branchId, id }: { branchId: string; id: string }) {
  const t = useT('payments')
  const format = useFormat()
  const status = useApi(giftPublicApi.status, { params: { branchId, id }, every: 3_000 })
  const wallet = useApi(giftPublicApi.wallet, {
    params: { branchId, id },
    enabled: Boolean(status.data?.code),
  })
  if (status.error) return <EmptyState title={t('gift_online.closed')} />
  if (!status.data) return <Loading />
  const s = status.data
  return (
    <div className="grid gap-3 text-center" role="status">
      <h1 className="text-2xl font-semibold">{t(`gift_online.state.${s.state}`)}</h1>
      <p className="text-lg">
        <bdi>{s.friendName}</bdi> · <span className="num">{format.money(s.amountFils)}</span>
      </p>
      {s.code && (
        <div className="rounded-card border border-line bg-surface p-4">
          <Code value={s.code} printable />
        </div>
      )}
      {s.code && <AddToWallet links={wallet.data} file="gift-card" />}
      <p className="text-ink-soft">{t(`gift_online.hint.${s.state}`)}</p>
    </div>
  )
}

function Buy({ branchId }: { branchId: string }) {
  const t = useT('payments')
  const { lang } = useI18n()
  const page = useApi(giftPublicApi.page, { params: { branchId } })
  if (page.error) {
    return (
      <>
        <h1 className="sr-only">{t('gift_online.title')}</h1>
        <EmptyState title={t('gift_online.closed')} />
      </>
    )
  }
  if (!page.data) return <Loading />
  const v = page.data
  const pick = (en: string, ar: string | null) => (lang === 'ar' ? (ar ?? en) : en)
  return (
    <BrandArea brand={v.brand}>
      <h1 className="text-2xl font-semibold">{t('gift_online.title')}</h1>
      <p className="mb-5 text-ink-soft">
        <bdi>{pick(v.venueName, v.venueNameAr)}</bdi> · <bdi>{pick(v.branchName, v.branchNameAr)}</bdi>
      </p>
      <Form branchId={branchId} page={v} />
    </BrandArea>
  )
}

const AMOUNTS = [10_000, 25_000, 50_000]

function Form({ branchId, page }: { branchId: string; page: GiftPage }) {
  const t = useT('payments')
  const format = useFormat()
  const errorText = useErrorText('payments')
  const { lang } = useI18n()
  const [amountFils, setAmount] = useState<number | null>(AMOUNTS[0] ?? null)
  const [friendName, setFriendName] = useState('')
  const [friendPhone, setFriendPhone] = useState('')
  const [note, setNote] = useState('')
  const [buyerName, setBuyerName] = useState('')
  const [buyerPhone, setBuyerPhone] = useState('')
  const [problem, setProblem] = useState('')
  const buy = useAction(giftPublicApi.buy)
  const amountFits = amountFils !== null && amountFils >= page.minFils && amountFils <= page.maxFils
  const ready =
    amountFits &&
    friendName.trim() &&
    buyerName.trim() &&
    friendPhone.trim().length >= 6 &&
    buyerPhone.trim().length >= 6
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!ready) return
    setProblem('')
    const gift = {
      amountFils,
      friendName,
      friendPhone,
      note: note.trim() || undefined,
      buyerName,
      buyerPhone,
      language: lang,
    }
    // Sent again after the answer got lost, it is the same order and not a second one.
    const sending = `gift:${branchId}`
    buy.mutate(
      { params: { branchId }, body: { requestId: sendingKey(sending, gift), ...gift } },
      {
        onSuccess: (r) => {
          sendingDone(sending)
          window.location.assign(r.payUrl)
        },
        onError: (err) => setProblem(errorText(err)),
      },
    )
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid grid-cols-3 gap-2">
        {AMOUNTS.map((a) => (
          <Button
            key={a}
            size="lg"
            variant={amountFils === a ? 'primary' : 'secondary'}
            aria-pressed={amountFils === a}
            onClick={() => setAmount(a)}
          >
            {format.money(a)}
          </Button>
        ))}
      </div>
      <MoneyField
        label={t('gift_online.amount')}
        hint={t('gift_online.limits', { min: format.money(page.minFils), max: format.money(page.maxFils) })}
        value={amountFils}
        onChange={setAmount}
      />
      <h2 className="text-lg font-semibold">{t('gift_online.for')}</h2>
      <TextField
        label={t('gift_online.friend_name')}
        required
        maxLength={40}
        value={friendName}
        onChange={(e) => setFriendName(e.target.value)}
      />
      <TextField
        label={t('gift_online.friend_phone')}
        required
        type="tel"
        dir="ltr"
        value={friendPhone}
        onChange={(e) => setFriendPhone(e.target.value)}
      />
      <TextField
        label={t('gift_online.note')}
        maxLength={120}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <h2 className="text-lg font-semibold">{t('gift_online.from')}</h2>
      <TextField
        label={t('gift_online.your_name')}
        required
        maxLength={40}
        autoComplete="name"
        value={buyerName}
        onChange={(e) => setBuyerName(e.target.value)}
      />
      <TextField
        label={t('gift_online.your_phone')}
        required
        type="tel"
        dir="ltr"
        autoComplete="tel"
        value={buyerPhone}
        onChange={(e) => setBuyerPhone(e.target.value)}
      />
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      <Button type="submit" size="lg" busy={buy.isPending} disabled={!ready}>
        {t('gift_online.pay')}
      </Button>
    </form>
  )
}
