import { type Order, orderingApi, type PhoneOrderFacts, phoneOrderApi } from '@mubinflow/contracts'
import { Bike, Link2, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Dialog, SelectField, TextField, Toggle, useErrorText, useToast } from '@/shared/ui'
import { type BasketLine, newLine } from './basket.ts'

/** Channels where somebody takes their food away, so where it goes and how it is paid matters. */
const AWAY = new Set(['phone', 'takeaway', 'own_delivery'])
export const isAway = (order: Order) => AWAY.has(order.channel) && order.tableIds.length === 0

/** Beside the menu while a caller orders: where it goes, what it costs to bring, when, their usual and the link. */
export function PhonePanel({ order, onAdd }: { order: Order; onAdd: (lines: BasketLine[]) => void }) {
  const t = useT('ordering')
  const facts = useApi(phoneOrderApi.facts, { params: { id: order.id }, live: ['ordering'] })
  const [editing, setEditing] = useState(false)
  const [linking, setLinking] = useState(false)
  const data = facts.data
  if (!data) return null
  const usual = data.usual?.lines ?? []
  return (
    <section
      aria-label={t('phone.title')}
      className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2"
    >
      <p className="me-auto min-w-0">
        <span className="font-semibold">
          {t(data.kind === 'delivery' ? 'phone.delivery_to' : 'phone.pickup', { zone: data.zone ?? '' })}
        </span>
        {data.address && <span className="text-ink-soft"> · {data.address}</span>}
        {/* A wanted time is already above the order, in its header. */}
        {!order.dueAt && (
          <span className="block text-sm text-ink-soft">
            {t('phone.promise', {
              count: data.leadMinutes + (data.zones.find((z) => z.name === data.zone)?.extraMinutes ?? 0),
            })}
          </span>
        )}
      </p>
      {/* Side by side on a phone, so that the menu keeps most of the screen. */}
      <div className="flex w-full gap-2 sm:w-auto [&>*]:flex-1">
        <Button
          size="lg"
          variant="secondary"
          icon={<Bike className="size-5" aria-hidden />}
          onClick={() => setEditing(true)}
        >
          {t('phone.details')}
        </Button>
        {usual.length > 0 && (
          <Button
            size="lg"
            variant="secondary"
            icon={<RotateCcw className="size-5" aria-hidden />}
            onClick={() =>
              onAdd(
                usual.map((l) =>
                  newLine({
                    menuItemId: l.menuItemId,
                    qty: l.qty,
                    options: l.options,
                    ...(l.choices.length ? { choices: l.choices } : {}),
                  }),
                ),
              )
            }
          >
            {t('phone.usual')}
          </Button>
        )}
        {data.canSendLink && order.totals.totalFils > order.paidFils && (
          <Button
            size="lg"
            variant="secondary"
            icon={<Link2 className="size-5" aria-hidden />}
            onClick={() => setLinking(true)}
          >
            {t('phone.link')}
          </Button>
        )}
      </div>
      {editing && <Details order={order} facts={data} onClose={() => setEditing(false)} />}
      {linking && <PayLink order={order} onClose={() => setLinking(false)} />}
    </section>
  )
}

/** A wanted time as the browser's own box writes it. */
const localTime = (iso: string) => {
  const at = new Date(iso)
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

function Details({ order, facts, onClose }: { order: Order; facts: PhoneOrderFacts; onClose: () => void }) {
  const t = useT('ordering')
  const localName = useLocalName()
  const { lang } = useI18n()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const [form, setForm] = useState({
    name: order.customerName ?? '',
    phone: order.phone ?? '',
    kind: facts.kind,
    zone: facts.zone ?? facts.zones[0]?.name ?? '',
    address: facts.address ?? '',
    at: order.dueAt ? localTime(order.dueAt) : '',
  })
  const save = useAction(phoneOrderApi.save, {
    refreshes: [orderingApi.order, orderingApi.board, phoneOrderApi.facts],
    onDone: onClose,
  })
  const set = (change: Partial<typeof form>) => setForm({ ...form, ...change })
  const zone = facts.zones.find((z) => z.name === form.zone)
  const delivery = form.kind === 'delivery'
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('phone.details')}
      footer={
        <Button
          size="lg"
          busy={save.isPending}
          disabled={form.phone.trim().length < 6}
          onClick={() =>
            save.mutate(
              {
                params: { id: order.id },
                body: {
                  name: form.name,
                  phone: form.phone,
                  kind: form.kind,
                  zone: delivery ? form.zone : null,
                  address: delivery ? form.address : null,
                  at: form.at ? new Date(form.at).toISOString() : null,
                },
              },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('phone.save')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <TextField
          label={t('customer.phone')}
          type="tel"
          dir="ltr"
          value={form.phone}
          onChange={(e) => set({ phone: e.target.value })}
        />
        <TextField
          label={t('customer.name')}
          value={form.name}
          onChange={(e) => set({ name: e.target.value })}
        />
        {facts.delivery && (
          <SelectField
            label={t('phone.how')}
            value={form.kind}
            onChange={(e) => set({ kind: e.target.value as typeof form.kind })}
            options={[
              { value: 'pickup', label: t('phone.pickup') },
              { value: 'delivery', label: t('phone.delivery') },
            ]}
          />
        )}
        {delivery && (
          <>
            {facts.addresses.length > 0 && (
              <ul className="grid gap-2" aria-label={t('phone.past')}>
                {facts.addresses.map((a) => (
                  <li key={`${a.zone}${a.address}`}>
                    <Button
                      size="lg"
                      variant="secondary"
                      onClick={() => set({ address: a.address, zone: a.zone ?? form.zone })}
                    >
                      {a.zone ? `${a.zone}: ${a.address}` : a.address}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <SelectField
              label={t('phone.area')}
              value={form.zone}
              onChange={(e) => set({ zone: e.target.value })}
              options={facts.zones.map((z) => ({
                value: z.name,
                label: `${z.name} · ${format.money(z.feeFils)}`,
              }))}
            />
            {zone && zone.minOrderFils > order.totals.totalFils && (
              <p className="text-sm text-ink-soft">
                {t('phone.smallest', { amount: format.money(zone.minOrderFils) })}
              </p>
            )}
            {facts.elsewhere.map((b) => (
              <p key={b.branchName} className="text-sm text-ink-soft">
                {t('phone.elsewhere', {
                  branch: localName({ name: b.branchName, nameAr: b.branchNameAr }),
                  areas: b.zones.join(lang === 'ar' ? '، ' : ', '),
                })}
              </p>
            ))}
            <TextField
              label={t('customer.address')}
              value={form.address}
              onChange={(e) => set({ address: e.target.value })}
            />
          </>
        )}
        <TextField
          label={t('customer.due')}
          hint={t('phone.promise', {
            count: facts.leadMinutes + (delivery ? (zone?.extraMinutes ?? 0) : 0),
          })}
          type="datetime-local"
          value={form.at}
          onChange={(e) => set({ at: e.target.value })}
        />
      </div>
    </Dialog>
  )
}

function PayLink({ order, onClose }: { order: Order; onClose: () => void }) {
  const t = useT('ordering')
  const { lang } = useI18n()
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const [language, setLanguage] = useState<'en' | 'ar'>(lang)
  const [hold, setHold] = useState(false)
  const send = useAction(phoneOrderApi.sendPayLink, {
    refreshes: [orderingApi.order, orderingApi.board],
    onDone: () => {
      toast('done', t('phone.link_sent'))
      onClose()
    },
  })
  const cooked = order.lines.some((l) => l.state === 'sent' && l.sentAt)
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('phone.link')}
      footer={
        <Button
          size="lg"
          busy={send.isPending}
          onClick={() =>
            send.mutate(
              { params: { id: order.id }, body: { language, holdKitchen: hold } },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('phone.send_link')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <SelectField
          label={t('phone.language')}
          value={language}
          onChange={(e) => setLanguage(e.target.value as 'en' | 'ar')}
          options={[
            { value: 'en', label: 'English' },
            { value: 'ar', label: 'العربية' },
          ]}
        />
        {!cooked && (
          <Toggle
            label={t('phone.hold')}
            hint={t('phone.hold_hint', { count: 20 })}
            checked={hold}
            onChange={setHold}
          />
        )}
      </div>
    </Dialog>
  )
}
