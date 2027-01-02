import { type TreatPage, treatsApi } from '@mubinflow/contracts'
import { Minus, Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { sendingDone, sendingKey } from '@/shared/lib/sending-key.ts'
import { BrandArea, Button, EmptyState, Loading, TextField, useErrorText } from '@/shared/ui'

export function Buy({ branchId }: { branchId: string }) {
  const t = useT('payments')
  const { lang } = useI18n()
  const page = useApi(treatsApi.page, { params: { branchId } })
  if (page.error) {
    return (
      <>
        <h1 className="sr-only">{t('treat.title')}</h1>
        <EmptyState title={t('treat.closed')} />
      </>
    )
  }
  if (!page.data) return <Loading />
  const v = page.data
  const pick = (en: string, ar: string | null) => (lang === 'ar' ? (ar ?? en) : en)
  return (
    <BrandArea brand={v.brand}>
      <h1 className="text-2xl font-semibold">{t('treat.title')}</h1>
      <p className="text-ink-soft">
        <bdi>{pick(v.venueName, v.venueNameAr)}</bdi> · <bdi>{pick(v.branchName, v.branchNameAr)}</bdi>
      </p>
      <p className="mb-5">{t('treat.intro')}</p>
      {v.items.length === 0 ? (
        <EmptyState title={t('treat.nothing')} />
      ) : (
        <Form branchId={branchId} page={v} />
      )}
    </BrandArea>
  )
}

function Form({ branchId, page }: { branchId: string; page: TreatPage }) {
  const t = useT('payments')
  const format = useFormat()
  const errorText = useErrorText('payments')
  const { lang } = useI18n()
  const [chosen, setChosen] = useState<Record<string, number>>({})
  const [buyerName, setBuyerName] = useState('')
  const [friendName, setFriendName] = useState('')
  const [note, setNote] = useState('')
  const [problem, setProblem] = useState('')
  const buy = useAction(treatsApi.buy)
  const items = Object.entries(chosen).flatMap(([menuItemId, qty]) => (qty > 0 ? [{ menuItemId, qty }] : []))
  const total = items.reduce(
    (sum, i) => sum + i.qty * (page.items.find((p) => p.id === i.menuItemId)?.priceFils ?? 0),
    0,
  )
  const ready = items.length > 0 && buyerName.trim() && friendName.trim()
  const change = (id: string, by: number) =>
    setChosen((now) => ({ ...now, [id]: Math.max(0, Math.min(10, (now[id] ?? 0) + by)) }))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!ready) return
    setProblem('')
    const treat = { items, buyerName, friendName, note: note.trim() || undefined, language: lang }
    // Sent again after the answer got lost, it is the same treat and not a second one.
    const sending = `treat:${branchId}`
    buy.mutate(
      { params: { branchId }, body: { requestId: sendingKey(sending, treat), ...treat } },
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
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-lg font-semibold">{t('treat.pick')}</legend>
        {page.items.map((item) => {
          const name = (lang === 'ar' && item.nameAr) || item.name
          const qty = chosen[item.id] ?? 0
          return (
            <div
              key={item.id}
              className="flex items-center justify-between gap-3 rounded-card border border-line bg-surface p-3"
            >
              <span className="grid">
                <bdi className="font-medium">{name}</bdi>
                <span className="text-sm text-ink-soft num">{format.money(item.priceFils)}</span>
              </span>
              <span className="flex items-center gap-2">
                {qty > 0 && (
                  <>
                    <Button
                      variant="secondary"
                      size="lg"
                      aria-label={`${t('treat.less')}: ${name}`}
                      onClick={() => change(item.id, -1)}
                    >
                      <Minus aria-hidden className="size-5" />
                    </Button>
                    <output className="min-w-6 text-center font-bold num">{qty}</output>
                  </>
                )}
                <Button
                  variant="secondary"
                  size="lg"
                  aria-label={`${t('treat.add')}: ${name}`}
                  onClick={() => change(item.id, 1)}
                >
                  <Plus aria-hidden className="size-5" />
                </Button>
              </span>
            </div>
          )
        })}
      </fieldset>
      <TextField
        label={t('treat.friend_name')}
        required
        maxLength={40}
        value={friendName}
        onChange={(e) => setFriendName(e.target.value)}
      />
      <TextField
        label={t('treat.your_name')}
        required
        maxLength={40}
        autoComplete="name"
        value={buyerName}
        onChange={(e) => setBuyerName(e.target.value)}
      />
      <TextField
        label={t('treat.note')}
        maxLength={120}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      {/* Said before any money moves. */}
      <p className="rounded-control bg-brand-soft p-3 font-medium">
        {t('treat.until', { date: format.date(page.usableUntil) })}
      </p>
      <p className="text-sm text-ink-soft">{t('treat.covers')}</p>
      {problem && (
        <p role="alert" className="text-danger">
          {problem}
        </p>
      )}
      <Button type="submit" size="lg" busy={buy.isPending} disabled={!ready}>
        {t('treat.pay', { amount: format.money(total) })}
      </Button>
    </form>
  )
}
