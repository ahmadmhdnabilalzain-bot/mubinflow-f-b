import { type PayLink, paymentsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Link2 } from 'lucide-react'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  MoneyField,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { QrCode } from '@/shared/ui/qr-code.tsx'

const HOURS = [1, 24, 72] as const

export interface PayLinkTarget {
  purpose: PayLink['purpose']
  /** The bill, the reservation or the house account. */
  referenceId: string
  /** What is offered first: usually all that is open. */
  amountFils: number
}

/** A button that opens the links of one bill, booking or account: make one, send it, show it, stop it. */
export function PayLinkButton({ target }: { target: PayLinkTarget }) {
  const t = useT('payments')
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        size="lg"
        variant="secondary"
        icon={<Link2 className="size-5" aria-hidden />}
        onClick={() => setOpen(true)}
      >
        {t('link.button')}
      </Button>
      {open && <PayLinks target={target} onClose={() => setOpen(false)} />}
    </>
  )
}

function PayLinks({ target, onClose }: { target: PayLinkTarget; onClose: () => void }) {
  const t = useT('payments')
  const links = useApi(paymentsApi.payLinks, {
    query: { referenceId: target.referenceId },
    // The till sees the money at once.
    live: ['payments'],
  })
  const live = links.data?.filter((l) => l.state === 'open' || l.state === 'part_paid') ?? []
  const done = links.data?.filter((l) => l.state !== 'open' && l.state !== 'part_paid') ?? []
  return (
    <Dialog open onClose={onClose} title={t('link.title')}>
      <div className="grid gap-4">
        {live.map((link) => (
          <Live key={link.id} link={link} />
        ))}
        {links.data && live.length === 0 && <New target={target} />}
        {done.length > 0 && (
          <ul className="grid gap-1 border-t border-line pt-3 text-ink-soft">
            {done.map((link) => (
              <Line key={link.id} link={link} />
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  )
}

function Line({ link }: { link: PayLink }) {
  const t = useT('payments')
  const format = useFormat()
  return (
    <li className="flex flex-wrap items-center justify-between gap-2">
      <span className="num">
        {format.dateTime(link.createdAt)} · {format.money(link.amountFils)}
      </span>
      <Badge tone={link.state === 'paid' ? 'good' : 'neutral'}>{t(`link.state.${link.state}`)}</Badge>
    </li>
  )
}

function New({ target }: { target: PayLinkTarget }) {
  const t = useT('payments')
  const { lang } = useI18n()
  const toast = useToast()
  const errorText = useErrorText('payments')
  // One number for this form, so that a second tap makes no second link.
  const [id] = useState(newId)
  const [amountFils, setAmount] = useState<number | null>(target.amountFils || null)
  const [hours, setHours] = useState<number>(24)
  const make = useAction(paymentsApi.createPayLink, { refreshes: [paymentsApi.payLinks] })
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (!amountFils) return
        make.mutate(
          {
            params: { id },
            body: {
              purpose: target.purpose,
              referenceId: target.referenceId,
              amountFils,
              hours,
              language: lang,
            },
          },
          { onError: (error) => toast('error', errorText(error)) },
        )
      }}
    >
      <MoneyField label={t('link.amount')} value={amountFils} onChange={setAmount} />
      <SelectField
        label={t('link.hours')}
        value={hours}
        onChange={(e) => setHours(Number(e.target.value))}
        options={HOURS.map((h) => ({ value: String(h), label: t(`link.hours_${h}`) }))}
      />
      <Button size="lg" type="submit" busy={make.isPending} disabled={!amountFils}>
        {t('link.make')}
      </Button>
    </form>
  )
}

function Live({ link }: { link: PayLink }) {
  const t = useT('payments')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('payments')
  const onError = (error: unknown) => toast('error', errorText(error))
  const [phone, setPhone] = useState('')
  const send = useAction(paymentsApi.sendPayLink, { refreshes: [paymentsApi.payLinks] })
  const withdraw = useAction(paymentsApi.withdrawPayLink, { refreshes: [paymentsApi.payLinks] })
  return (
    <section className="grid justify-items-center gap-3">
      <p className="text-2xl font-bold num">{format.money(link.amountFils - link.paidFils)}</p>
      <Badge tone="warn">{t(`link.state.${link.state}`)}</Badge>
      <p className="text-ink-soft">{t('link.scan')}</p>
      <QrCode value={link.url} label={t('link.scan')} />
      <Button
        variant="secondary"
        onClick={() => navigator.clipboard.writeText(link.url).then(() => toast('done', t('link.copied')))}
      >
        {t('link.copy')}
      </Button>
      <form
        className="grid w-full gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          send.mutate(
            { params: { id: link.id }, body: { phone } },
            { onError, onSuccess: () => toast('done', t('link.sent')) },
          )
        }}
      >
        <TextField
          label={t('link.phone')}
          type="tel"
          dir="ltr"
          autoComplete="off"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <Button size="lg" type="submit" busy={send.isPending} disabled={phone.trim().length < 7}>
          {t('link.send')}
        </Button>
      </form>
      {link.sentTo && <p className="text-sm">{t('link.sent_to', { end: link.sentTo })}</p>}
      <Button
        variant="quiet"
        busy={withdraw.isPending}
        onClick={() => withdraw.mutate({ params: { id: link.id } }, { onError })}
      >
        {t('link.withdraw')}
      </Button>
    </section>
  )
}
