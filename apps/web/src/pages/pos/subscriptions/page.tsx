import {
  catalogApi,
  type GuestCard,
  type GuestSubscription,
  guestsApi,
  paymentsApi,
} from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { renderSVG } from 'uqr'
import { useSession } from '@/entities/session'
import { GuestSearch } from '@/features/guests/parts'
import { TillHeader } from '@/features/payments/till-header.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  ChipGroup,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PrintButton,
  QueryView,
  ScreenBody,
  SelectField,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

type Method = 'cash' | 'card' | 'bank_transfer'
type Open =
  | { what: 'new' }
  | { what: 'plan' }
  | { what: 'rules' }
  | { what: 'renewal' }
  | { what: 'renew' | 'link'; row: GuestSubscription }

const refreshes = [guestsApi.subscriptions, guestsApi.mealPlans, paymentsApi.till]

export default function SubscriptionsPage() {
  const t = useT('payments')
  const name = useLocalName()
  const format = useFormat()
  const { can } = useSession()
  const errorText = useErrorText('payments')
  const toast = useToast()
  const list = useApi(guestsApi.subscriptions, { live: ['guests'] })
  const [open, setOpen] = useState<Open | null>(null)
  const change = useAction(guestsApi.setSubscription, { refreshes })
  const act = (id: string, action: 'pause' | 'resume' | 'end') =>
    change.mutate({ params: { id }, body: { action } }, { onError: (e) => toast('error', errorText(e)) })
  const close = () => setOpen(null)
  return (
    <div className="flex h-full flex-col">
      <TillHeader title={t('meal.title')} />
      <ScreenBody className="p-3 sm:p-4">
        <div className="mx-auto grid max-w-3xl gap-3">
          <div className="flex flex-wrap justify-end gap-2">
            {can('guests.credit') && (
              <Button size="lg" variant="secondary" onClick={() => setOpen({ what: 'plan' })}>
                {t('meal.add_plan')}
              </Button>
            )}
            {can('guests.credit') && (
              <Button size="lg" variant="quiet" onClick={() => setOpen({ what: 'rules' })}>
                {t('meal.pause_rules')}
              </Button>
            )}
            {can('guests.credit') && (
              <Button size="lg" variant="quiet" onClick={() => setOpen({ what: 'renewal' })}>
                {t('meal.renewal_rules')}
              </Button>
            )}
            <Button size="lg" onClick={() => setOpen({ what: 'new' })}>
              {t('meal.new')}
            </Button>
          </div>
          <NotPaid rows={(list.data ?? []).filter((r) => r.due || r.unpaidSince)} />
          <QueryView query={list}>
            {(rows) =>
              rows.length === 0 ? (
                <EmptyState title={t('meal.empty')} body={t('meal.empty_body')} />
              ) : (
                <ul className="grid gap-3">
                  {rows.map((row) => (
                    <li
                      key={row.id}
                      data-subscriber={row.guestName}
                      className="grid gap-2 rounded-card border border-line bg-surface p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-lg font-semibold">{row.guestName}</h2>
                        {row.due && <Badge tone="warn">{t('meal.due')}</Badge>}
                        {row.unpaidSince ? (
                          <Badge tone="warn">{t('meal.unpaid')}</Badge>
                        ) : (
                          row.status !== 'active' && <Badge>{t(`meal.status_${row.status}`)}</Badge>
                        )}
                      </div>
                      <p>
                        {name({ name: row.plan, nameAr: row.planAr })} ·{' '}
                        <span className="num">{format.money(row.priceFils)}</span>
                      </p>
                      <p className="text-sm text-ink-soft">
                        {t('meal.left_until', { count: row.usesLeft, date: format.date(row.periodEnd) })}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {row.due && (
                          <Button size="lg" onClick={() => setOpen({ what: 'renew', row })}>
                            {t('meal.renew')}
                          </Button>
                        )}
                        {row.status === 'active' && (
                          <Button size="lg" variant="secondary" onClick={() => act(row.id, 'pause')}>
                            {t('meal.pause')}
                          </Button>
                        )}
                        {row.status === 'paused' && !row.unpaidSince && (
                          <Button size="lg" variant="secondary" onClick={() => act(row.id, 'resume')}>
                            {t('meal.resume')}
                          </Button>
                        )}
                        <Button size="lg" variant="secondary" onClick={() => setOpen({ what: 'link', row })}>
                          {t('meal.link')}
                        </Button>
                        {row.status !== 'ended' && (
                          <Button size="lg" variant="quiet" onClick={() => act(row.id, 'end')}>
                            {t('meal.end')}
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )
            }
          </QueryView>
        </div>
      </ScreenBody>
      {open?.what === 'new' && <Sell onClose={close} />}
      {open?.what === 'renew' && <Renew row={open.row} onClose={close} />}
      {open?.what === 'plan' && <PlanForm onClose={close} />}
      {open?.what === 'rules' && <PauseRulesForm onClose={close} />}
      {open?.what === 'renewal' && <RenewalRulesForm onClose={close} />}
      {open?.what === 'link' && <Link row={open.row} onClose={close} />}
    </div>
  )
}

function useFailed() {
  const errorText = useErrorText('payments')
  const toast = useToast()
  return { onError: (e: unknown) => toast('error', errorText(e)) }
}

function PaidBy({ value, onChange }: { value: Method; onChange: (method: Method) => void }) {
  const t = useT('payments')
  return (
    <SelectField
      label={t('meal.paid_by')}
      value={value}
      onChange={(e) => onChange(e.target.value as Method)}
      options={(['card', 'cash', 'bank_transfer'] as const).map((m) => ({
        value: m,
        label: t(`meal.method_${m}`),
      }))}
    />
  )
}

/** The code the guest shows at the till to use what they paid for. Shown once. */
function Code({ code, onClose }: { code: string; onClose: () => void }) {
  const t = useT('payments')
  return (
    <Dialog open onClose={onClose} title={t('meal.code_title')}>
      <p className="mb-2">{t('meal.code_note')}</p>
      <p className="num text-center text-3xl font-semibold" dir="ltr">
        {code}
      </p>
    </Dialog>
  )
}

function Sell({ onClose }: { onClose: () => void }) {
  const t = useT('payments')
  const name = useLocalName()
  const format = useFormat()
  const failed = useFailed()
  const plans = useApi(guestsApi.mealPlans)
  const offered = (plans.data ?? []).filter((p) => p.active)
  // One number for one dialog, so that a second tap takes no more money.
  const [paymentId] = useState(newId)
  const [guest, setGuest] = useState<Pick<GuestCard, 'id' | 'name'> | null>(null)
  const [chosen, setChosen] = useState('')
  const [method, setMethod] = useState<Method>('card')
  const sell = useAction(paymentsApi.subscribe, { refreshes })
  const planId = chosen || offered[0]?.id || ''
  if (sell.data) return <Code code={sell.data.code} onClose={onClose} />
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('meal.new')}
      footer={
        <Button
          size="lg"
          busy={sell.isPending}
          disabled={!guest || !planId}
          onClick={() =>
            sell.mutate({ body: { paymentId, planId, guestId: guest?.id as string, method } }, failed)
          }
        >
          {t('meal.take')}
        </Button>
      }
    >
      <div className="grid gap-3">
        {guest ? (
          <p className="font-medium">{guest.name}</p>
        ) : (
          <GuestSearch label={t('meal.guest')} onPick={setGuest} />
        )}
        <SelectField
          label={t('meal.plan')}
          value={planId}
          onChange={(e) => setChosen(e.target.value)}
          options={offered.map((p) => ({
            value: p.id,
            label: `${name(p)} · ${format.money(p.priceFils)}`,
          }))}
        />
        <PaidBy value={method} onChange={setMethod} />
      </div>
    </Dialog>
  )
}

function Renew({ row, onClose }: { row: GuestSubscription; onClose: () => void }) {
  const t = useT('payments')
  const format = useFormat()
  const failed = useFailed()
  const [paymentId] = useState(newId)
  const [method, setMethod] = useState<Method>('card')
  const renew = useAction(paymentsApi.renewSubscription, { refreshes })
  if (renew.data) return <Code code={renew.data.code} onClose={onClose} />
  return (
    <Dialog
      open
      size="sm"
      onClose={onClose}
      title={`${t('meal.renew')}: ${row.guestName}`}
      footer={
        <Button
          size="lg"
          busy={renew.isPending}
          onClick={() => renew.mutate({ params: { id: row.id }, body: { paymentId, method } }, failed)}
        >
          {t('meal.take_amount', { amount: format.money(row.priceFils) })}
        </Button>
      }
    >
      <PaidBy value={method} onChange={setMethod} />
    </Dialog>
  )
}

function PlanForm({ onClose }: { onClose: () => void }) {
  const t = useT('payments')
  const name = useLocalName()
  const failed = useFailed()
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'counter' } })
  const [id] = useState(newId)
  const [title, setTitle] = useState('')
  const [titleAr, setTitleAr] = useState('')
  const [price, setPrice] = useState<number | null>(null)
  const [uses, setUses] = useState('20')
  const [items, setItems] = useState<string[]>([])
  const save = useAction(guestsApi.saveMealPlan, { refreshes, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('meal.add_plan')}
      footer={
        <Button
          size="lg"
          busy={save.isPending}
          disabled={!title.trim() || !price || !Number(uses) || items.length === 0}
          onClick={() =>
            save.mutate(
              {
                params: { id },
                body: {
                  name: title,
                  nameAr: titleAr,
                  priceFils: price as number,
                  uses: Number(uses),
                  menuItemIds: items,
                },
              },
              failed,
            )
          }
        >
          {t('meal.save_plan')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField label={t('meal.plan_name')} value={title} onChange={(e) => setTitle(e.target.value)} />
        <TextField
          label={t('meal.plan_name_ar')}
          value={titleAr}
          dir="rtl"
          onChange={(e) => setTitleAr(e.target.value)}
        />
        <MoneyField label={t('meal.price')} value={price} onChange={setPrice} />
        <TextField
          label={t('meal.uses')}
          value={uses}
          dir="ltr"
          inputMode="numeric"
          onChange={(e) => setUses(e.target.value.replace(/\D/g, ''))}
        />
        <ChipGroup
          label={t('meal.covers')}
          value={items}
          onChange={setItems}
          options={(menu.data?.items ?? []).map((i) => ({ value: i.id, label: name(i) }))}
        />
      </div>
    </Dialog>
  )
}

function PauseRulesForm({ onClose }: { onClose: () => void }) {
  const t = useT('payments')
  const failed = useFailed()
  const saved = useApi(guestsApi.pauseRules)
  const [typed, setTyped] = useState<{ minDays?: string; perYear?: string }>({})
  const save = useAction(guestsApi.savePauseRules, { refreshes: [guestsApi.pauseRules], onDone: onClose })
  const minDays = typed.minDays ?? String(saved.data?.minDays ?? '')
  const perYear = typed.perYear ?? String(saved.data?.perYear ?? '')
  const digits = (text: string) => text.replace(/\D/g, '').slice(0, 2)
  return (
    <Dialog
      open
      size="sm"
      onClose={onClose}
      title={t('meal.pause_rules')}
      footer={
        <Button
          size="lg"
          busy={save.isPending}
          disabled={!minDays || !perYear}
          onClick={() =>
            save.mutate({ body: { minDays: Number(minDays), perYear: Number(perYear) } }, failed)
          }
        >
          {t('meal.save_rules')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField
          label={t('meal.pause_min_days')}
          value={minDays}
          dir="ltr"
          inputMode="numeric"
          onChange={(e) => setTyped({ ...typed, minDays: digits(e.target.value) })}
        />
        <TextField
          label={t('meal.pause_per_year')}
          value={perYear}
          dir="ltr"
          inputMode="numeric"
          onChange={(e) => setTyped({ ...typed, perYear: digits(e.target.value) })}
        />
      </div>
    </Dialog>
  )
}

function Link({ row, onClose }: { row: GuestSubscription; onClose: () => void }) {
  const t = useT('payments')
  const url = `${location.origin}/meal-plan/${row.token}`
  return (
    <Dialog open size="sm" onClose={onClose} title={t('meal.link')}>
      <div className="grid justify-items-center gap-3">
        <p>{t('meal.link_note')}</p>
        <img
          className="size-52"
          alt={t('meal.link')}
          src={`data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(url))}`}
        />
        <a className="break-all text-sm underline" dir="ltr" href={url}>
          {url}
        </a>
      </div>
    </Dialog>
  )
}

/** Who owes a month, on one list that can be taken on paper or into a sheet. */
function NotPaid({ rows }: { rows: GuestSubscription[] }) {
  const t = useT('payments')
  const name = useLocalName()
  const format = useFormat()
  if (rows.length === 0) return null
  return (
    <section
      className="grid gap-2 rounded-card border border-line bg-surface p-4"
      aria-label={t('meal.not_paid')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('meal.not_paid')}</h2>
        <div className="flex gap-2">
          <ExportButton
            fileName={t('meal.not_paid')}
            rows={rows}
            columns={[
              { header: t('meal.guest'), value: (r) => r.guestName },
              { header: t('meal.plan'), value: (r) => name({ name: r.plan, nameAr: r.planAr }) },
              { header: t('meal.price'), kind: 'money' as const, value: (r) => r.priceFils },
              { header: t('meal.ended'), value: (r) => r.periodEnd },
              { header: t('meal.asked'), value: (r) => r.reminded ?? 0 },
            ]}
          />
          <PrintButton />
        </div>
      </div>
      <ul className="grid gap-1">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap justify-between gap-2">
            <span>{r.guestName}</span>
            <span className="text-ink-soft">
              {t('meal.owes', {
                date: format.date(r.periodEnd),
                count: r.reminded ?? 0,
              })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function RenewalRulesForm({ onClose }: { onClose: () => void }) {
  const t = useT('payments')
  const failed = useFailed()
  const saved = useApi(guestsApi.renewalRules)
  const [typed, setTyped] = useState<{ send?: boolean; graceDays?: string }>({})
  const save = useAction(guestsApi.saveRenewalRules, {
    refreshes: [guestsApi.renewalRules],
    onDone: onClose,
  })
  const send = typed.send ?? saved.data?.send ?? false
  const graceDays = typed.graceDays ?? String(saved.data?.graceDays ?? '')
  return (
    <Dialog
      open
      size="sm"
      onClose={onClose}
      title={t('meal.renewal_rules')}
      footer={
        <Button
          size="lg"
          busy={save.isPending}
          disabled={graceDays === ''}
          onClick={() => save.mutate({ body: { send, graceDays: Math.min(30, Number(graceDays)) } }, failed)}
        >
          {t('meal.save_rules')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <p className="text-ink-soft">{t('meal.renewal_intro')}</p>
        <Toggle
          label={t('meal.renewal_send')}
          checked={send}
          onChange={(v) => setTyped({ ...typed, send: v })}
        />
        <TextField
          label={t('meal.grace_days')}
          value={graceDays}
          dir="ltr"
          inputMode="numeric"
          onChange={(e) => setTyped({ ...typed, graceDays: e.target.value.replace(/\D/g, '').slice(0, 2) })}
        />
      </div>
    </Dialog>
  )
}
