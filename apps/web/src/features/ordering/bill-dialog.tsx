import { type Buyer, type Check, EMIRATES, type Order, orderingApi, taxApi } from '@mubinflow/contracts'
import { Printer } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useQtyText } from '@/entities/order'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Dialog,
  LinkButton,
  MoneyField,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { Chip, Stepper } from './choice-chip.tsx'

type Mode = 'none' | 'seat' | 'even' | 'items' | 'amount'
const REFRESH = [orderingApi.order, orderingApi.board]

/** Splitting the bill and printing it. Taking the money is the till's work. */
export function BillDialog({
  order,
  unsent,
  onClose,
}: {
  order: Order
  unsent: number
  onClose: () => void
}) {
  const t = useT('ordering')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const onError = (e: unknown) => toast('error', errorText(e))
  const split = useAction(orderingApi.split, { refreshes: REFRESH })
  const [mode, setMode] = useState<Mode | null>(null)
  const [ways, setWays] = useState(order.covers && order.covers > 1 ? order.covers : 2)
  const [first, setFirst] = useState<number | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const billable = order.lines.filter((l) => l.state === 'draft' || l.state === 'sent')
  const open = order.status === 'open'
  const run = (body: Parameters<typeof split.mutate>[0]['body']) =>
    split.mutate({ params: { id: order.id }, body }, { onError, onSuccess: () => setMode(null) })
  const modes: Mode[] = ['seat', 'even', 'items', 'amount']
  return (
    <Dialog open onClose={onClose} title={t('bill.title')} size="lg">
      <div className="grid gap-5">
        {unsent > 0 && <p className="rounded-card bg-warn-soft p-3">{t('bill.unsent', { count: unsent })}</p>}
        {open && billable.length > 0 && order.paidFils === 0 && (
          <fieldset className="grid gap-3">
            <legend className="mb-2 font-semibold">{t('split.title')}</legend>
            <div className="flex flex-wrap gap-2">
              {modes.map((m) => (
                <Chip
                  key={m}
                  on={mode === m}
                  onClick={() => (m === 'seat' ? run({ by: 'seat' }) : setMode(m))}
                >
                  {t(`split.${m}`)}
                </Chip>
              ))}
              {order.checks.length > 1 && (
                <Chip on={false} onClick={() => run({ by: 'none' })}>
                  {t('split.none')}
                </Chip>
              )}
            </div>
            {mode === 'even' && (
              <div className="flex flex-wrap items-center gap-3">
                <Stepper
                  value={ways}
                  onChange={setWays}
                  min={2}
                  max={50}
                  label={t('split.ways')}
                  less={t('sheet.less')}
                  more={t('sheet.more')}
                />
                <Button size="lg" onClick={() => run({ by: 'even', ways })}>
                  {t('split.do')}
                </Button>
              </div>
            )}
            {mode === 'amount' && (
              <div className="flex flex-wrap items-end gap-3">
                <MoneyField label={t('split.first_amount')} value={first} onChange={setFirst} />
                <Button
                  size="lg"
                  disabled={!first || first >= order.totals.totalFils}
                  onClick={() =>
                    first && run({ by: 'amount', amounts: [first, order.totals.totalFils - first] })
                  }
                >
                  {t('split.do')}
                </Button>
              </div>
            )}
            {mode === 'items' && (
              <div className="grid gap-2">
                <p className="text-ink-soft">{t('split.choose_items')}</p>
                <ItemPicker order={order} picked={picked} onChange={setPicked} />
                <Button
                  size="lg"
                  disabled={picked.length === 0}
                  onClick={() => run({ by: 'items', checks: [picked] })}
                >
                  {t('split.do')}
                </Button>
              </div>
            )}
          </fieldset>
        )}
        <ul className="grid gap-3 sm:grid-cols-2">
          {order.checks
            .filter((c) => c.lines.length > 0)
            .map((check) => (
              <CheckCard key={check.id} check={check} count={order.checks.length} />
            ))}
        </ul>
        {billable.length === 0 && <p className="text-ink-soft">{t('bill.empty')}</p>}
        <p className="flex justify-between border-t border-line pt-3 text-lg font-semibold">
          <span>{t('bill.order_total')}</span>
          <span className="num">{format.money(order.totals.totalFils)}</span>
        </p>
      </div>
    </Dialog>
  )
}

function ItemPicker({
  order,
  picked,
  onChange,
}: {
  order: Order
  picked: string[]
  onChange: (ids: string[]) => void
}) {
  const localName = useLocalName()
  const qtyText = useQtyText()
  return (
    <div className="flex flex-wrap gap-2">
      {order.lines
        .filter((l) => l.state === 'draft' || l.state === 'sent')
        .map((line) => (
          <Chip
            key={line.id}
            on={picked.includes(line.id)}
            onClick={() =>
              onChange(picked.includes(line.id) ? picked.filter((x) => x !== line.id) : [...picked, line.id])
            }
          >
            {qtyText(line)} {localName(line)}
          </Chip>
        ))}
    </div>
  )
}

function CheckCard({ check, count }: { check: Check; count: number }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const format = useFormat()
  const qtyText = useQtyText()
  const { can } = useSession()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const navigate = useNavigate()
  const onError = (e: unknown) => toast('error', errorText(e))
  const print = useAction(orderingApi.printBill, {
    refreshes: REFRESH,
    onDone: () => navigate(`/print/bill/${check.id}`),
  })
  const buyer = useAction(orderingApi.setBuyer, { refreshes: REFRESH })
  const free = useAction(orderingApi.closeFree, { refreshes: REFRESH })
  const [company, setCompany] = useState(false)
  const [name, setName] = useState(check.buyer?.name ?? '')
  const [trn, setTrn] = useState(check.buyer?.trn ?? '')
  const [address, setAddress] = useState(check.buyer?.address ?? '')
  const [emirate, setEmirate] = useState(check.buyer?.emirate ?? '')
  // A company dealt with before is found by what is typed into either of the first two fields.
  const search = (trn.trim().length >= 4 ? trn : name).trim()
  const known = useApi(taxApi.knownBuyers, {
    query: { search },
    enabled: company && search.length >= 2,
    keepPrevious: true,
  })
  const fill = (found: Buyer) => {
    setName(found.name)
    setTrn(found.trn ?? '')
    setAddress(found.address ?? '')
    setEmirate(found.emirate ?? '')
  }
  return (
    <li className="grid content-start gap-2 rounded-card border border-line p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">
          {count > 1 ? t('bill.check', { number: check.number }) : t('bill.one_check')}
        </h3>
        {check.status === 'paid' && (
          <Badge tone="good">{t('bill.paid', { number: check.invoiceNumber ?? '' })}</Badge>
        )}
      </div>
      <ul className="text-sm">
        {check.lines.map((line) => (
          <li key={line.lineId} className="flex justify-between gap-2">
            <span>
              <span className="num">{qtyText(line)}</span> {localName(line)}
            </span>
            <span className="num">{format.amount(line.amountFils)}</span>
          </li>
        ))}
      </ul>
      <p className="flex justify-between font-semibold">
        <span>{t('ticket.total')}</span>
        <span className="num">{format.money(check.totals.totalFils)}</span>
      </p>
      {check.paidFils > 0 && check.status === 'open' && (
        <p className="flex justify-between">
          <span>{t('bill.still_open')}</span>
          <span className="num">{format.money(check.openFils)}</span>
        </p>
      )}
      {check.buyer && <p className="text-sm">{t('bill.for', { name: check.buyer.name })}</p>}
      {check.status === 'open' && check.totals.totalFils > 0 && can('payments.take') && (
        <LinkButton to={`/pos/pay/${check.id}`} size="lg">
          {t('payments:pay.now')}
        </LinkButton>
      )}
      <Button
        size="lg"
        busy={print.isPending}
        icon={<Printer className="size-5" aria-hidden />}
        onClick={() => print.mutate({ params: { id: check.id } }, { onError })}
      >
        {check.billPrints > 0 ? t('bill.print_again') : t('bill.print')}
      </Button>
      {check.status === 'open' && check.totals.totalFils === 0 && (
        <Button
          size="lg"
          variant="secondary"
          onClick={() => free.mutate({ params: { id: check.id } }, { onError })}
        >
          {t('bill.close_free')}
        </Button>
      )}
      {check.status === 'open' && (
        <Button variant="quiet" size="lg" aria-expanded={company} onClick={() => setCompany(!company)}>
          {t('bill.company')}
        </Button>
      )}
      {company && (
        <div className="grid gap-2">
          <TextField label={t('bill.company_name')} value={name} onChange={(e) => setName(e.target.value)} />
          <TextField
            label={t('bill.company_trn')}
            dir="ltr"
            inputMode="numeric"
            value={trn}
            onChange={(e) => setTrn(e.target.value)}
          />
          {known.data?.some((k) => k.name !== name || (k.address ?? '') !== address) && (
            <fieldset className="grid gap-1">
              <legend className="mb-1 text-sm font-medium">{t('bill.company_known')}</legend>
              {known.data.map((k) => (
                <Button key={k.trn ?? k.name} size="lg" variant="secondary" onClick={() => fill(k)}>
                  {k.name}
                  {k.trn && <span className="num" dir="ltr">{` · ${k.trn}`}</span>}
                </Button>
              ))}
            </fieldset>
          )}
          <TextField
            label={t('bill.company_address')}
            hint={t('bill.company_address_hint')}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          <SelectField
            label={t('bill.company_emirate')}
            value={emirate}
            onChange={(e) => setEmirate(e.target.value)}
            options={[
              { value: '', label: '—' },
              ...EMIRATES.map((e) => ({ value: e, label: t(`common:emirate.${e}`) })),
            ]}
          />
          <Button
            size="lg"
            variant="secondary"
            onClick={() =>
              buyer.mutate(
                {
                  params: { id: check.id },
                  body: {
                    buyer: name
                      ? { name, trn: trn || null, address: address || null, emirate: emirate || null }
                      : null,
                  },
                },
                { onError, onSuccess: () => setCompany(false) },
              )
            }
          >
            {t('common:save')}
          </Button>
        </div>
      )}
    </li>
  )
}
