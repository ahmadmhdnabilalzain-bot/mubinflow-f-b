import { type GuestSurplus, surplusApi } from '@mubinflow/contracts'
import { Minus, Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { useGuestDetails } from '@/entities/guest-visit'
import { GuestShell } from '@/features/reservations/guest-shell'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, EmptyState, IconButton, Loading, TextField, useErrorText } from '@/shared/ui'

/** What is left today at a lower price, to collect from the venue. */
export default function LeftoversPage() {
  const t = useT('surplus')
  const { branchId = '' } = useParams()
  const [query] = useSearchParams()
  const order = query.get('order')
  return (
    <GuestShell>
      {order ? (
        <Status branchId={branchId} orderId={order} />
      ) : (
        <Offers branchId={branchId} title={t('guest.title')} />
      )}
    </GuestShell>
  )
}

function Status({ branchId, orderId }: { branchId: string; orderId: string }) {
  const t = useT('surplus')
  const format = useFormat()
  const status = useApi(surplusApi.guestStatus, { params: { branchId, orderId }, every: 5_000 })
  if (!status.data) return <Loading />
  const { state, number, collectUntil } = status.data
  return (
    <div role="status" className="grid gap-2" data-testid="leftovers-status">
      <h1 className="text-2xl font-semibold">{t(`guest.${state}`)}</h1>
      {state === 'paid' && (
        <>
          <p className="text-lg">{t('guest.number', { number })}</p>
          <p>{t('guest.collect', { time: format.time(collectUntil) })}</p>
        </>
      )}
    </div>
  )
}

function Offers({ branchId, title }: { branchId: string; title: string }) {
  const t = useT('surplus')
  const { lang } = useI18n()
  const view = useApi(surplusApi.guestView, { params: { branchId }, every: 30_000 })
  if (view.error) return <EmptyState title={t('guest.none')} />
  if (!view.data) return <Loading />
  return (
    <>
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="mb-4 text-ink-soft">
        <bdi>{lang === 'ar' ? (view.data.venueAr ?? view.data.venue) : view.data.venue}</bdi>
      </p>
      {view.data.offers.length === 0 ? (
        <EmptyState title={t('guest.none')} />
      ) : (
        <Take branchId={branchId} offers={view.data.offers} />
      )}
    </>
  )
}

function Take({ branchId, offers }: { branchId: string; offers: GuestSurplus['offers'] }) {
  const t = useT('surplus')
  const format = useFormat()
  const errorText = useErrorText('ordering')
  const { lang } = useI18n()
  const known = useGuestDetails()
  const [picks, setPicks] = useState<Record<string, number>>({})
  const [form, setForm] = useState({ name: known?.name ?? '', phone: known?.phone ?? '' })
  const take = useAction(surplusApi.guestOrder, {
    refreshes: [surplusApi.guestView],
    onDone: ({ payUrl }) => window.location.assign(payUrl),
  })
  const chosen = offers.flatMap((o) => {
    const qty = Math.min(picks[o.id] ?? 0, o.left)
    return qty > 0 ? [{ offer: o, qty }] : []
  })
  const total = chosen.reduce((sum, c) => sum + c.offer.priceFils * c.qty, 0)
  const ready = chosen.length > 0 && form.name.trim() && form.phone.replace(/\D/g, '').length >= 7
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (ready) {
      take.mutate({
        params: { branchId },
        body: {
          lines: chosen.map((c) => ({ surplusId: c.offer.id, qty: c.qty })),
          ...form,
          language: lang,
        },
      })
    }
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      {offers.map((o) => {
        const name = lang === 'ar' ? (o.nameAr ?? o.name) : o.name
        const qty = Math.min(picks[o.id] ?? 0, o.left)
        return (
          <div key={o.id} data-offer={o.name} className="flex items-center gap-2 border-b border-line pb-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                <bdi>{name}</bdi>
              </p>
              <p>
                {format.money(o.priceFils)}{' '}
                <s className="text-sm text-ink-soft">{format.money(o.menuPriceFils)}</s>
              </p>
              <p className="text-sm text-ink-soft">
                {[
                  t('guest.left', { count: o.left }),
                  t('until', { time: format.time(o.collectUntil) }),
                  o.allergens.length
                    ? t('guest.allergens', {
                        list: o.allergens.map((a) => t(`ordering:allergen.${a}`)).join(t('list_comma')),
                      })
                    : t('guest.no_allergens'),
                ].join(' · ')}
              </p>
            </div>
            <IconButton
              label={t('guest.less', { name })}
              disabled={qty === 0}
              onClick={() => setPicks({ ...picks, [o.id]: qty - 1 })}
            >
              <Minus className="size-4" aria-hidden />
            </IconButton>
            <output className="w-6 text-center font-semibold num">{qty}</output>
            <IconButton
              label={t('guest.more', { name })}
              disabled={qty >= o.left || qty >= 20}
              onClick={() => setPicks({ ...picks, [o.id]: qty + 1 })}
            >
              <Plus className="size-4" aria-hidden />
            </IconButton>
          </div>
        )
      })}
      <TextField
        label={t('guest.name')}
        autoComplete="name"
        value={form.name}
        onChange={(e) => setForm({ ...form, name: e.target.value })}
      />
      <TextField
        label={t('guest.phone')}
        type="tel"
        dir="ltr"
        autoComplete="tel"
        value={form.phone}
        onChange={(e) => setForm({ ...form, phone: e.target.value })}
      />
      <p className="text-sm text-ink-soft">{t('guest.terms')}</p>
      {take.error && (
        <p role="alert" className="text-danger">
          {errorText(take.error)}
        </p>
      )}
      <Button type="submit" size="lg" busy={take.isPending} disabled={!ready}>
        {t('guest.pay', { amount: format.money(total) })}
      </Button>
    </form>
  )
}
