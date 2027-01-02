import { groupsApi, type InternalOrder, type KitchenSetup, type SupplyItem } from '@mubinflow/contracts'
import { addDays, type Fils, newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useSession } from '@/entities/session'
import { CountField, todayDate } from '@/features/segments/common.tsx'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  ConfirmDialog,
  Dialog,
  EmptyState,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Tabs,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [groupsApi.orders, groupsApi.plan]
const TONES = { requested: 'info', sent: 'warn', received: 'good', cancelled: 'danger' } as const

function useFail() {
  const toast = useToast()
  const errorText = useErrorText('segments')
  return (e: unknown) => toast('error', errorText(e))
}

export default function KitchenOrdersPage() {
  const t = useT('segments')
  const [tab, setTab] = useState('orders')
  const [ordering, setOrdering] = useState(false)
  const { branch, can } = useSession()
  const setup = useApi(groupsApi.kitchen, { live: ['segments'] })
  const isKitchen = setup.data?.kitchenBranchId === branch.id
  const may = can('segments.groups')
  return (
    <>
      <PageHeader
        title={t('kitchen.title')}
        intro={t(isKitchen ? 'kitchen.intro_kitchen' : 'kitchen.intro')}
        actions={
          setup.data?.kitchenBranchId &&
          !isKitchen && <Button onClick={() => setOrdering(true)}>{t('kitchen.new')}</Button>
        }
      />
      <QueryView query={setup}>
        {(data) => (
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'orders', label: t('bakery.orders'), content: <Orders isKitchen={isKitchen} /> },
              ...(isKitchen ? [{ key: 'plan', label: t('bakery.production'), content: <Plan /> }] : []),
              ...(may ? [{ key: 'setup', label: t('kitchen.setup'), content: <Setup setup={data} /> }] : []),
            ]}
          />
        )}
      </QueryView>
      {ordering && setup.data && <OrderForm items={setup.data.items} onClose={() => setOrdering(false)} />}
    </>
  )
}

function useBranchName() {
  const { me } = useSession()
  const name = useLocalName()
  return (id: string) => {
    const branch = me.branches.find((b) => b.id === id)
    return branch ? name(branch) : ''
  }
}

function Orders({ isKitchen }: { isKitchen: boolean }) {
  const t = useT('segments')
  const [which, setWhich] = useState<'open' | 'past'>('open')
  const orders = useApi(groupsApi.orders, { query: { which }, live: ['segments'] })
  return (
    <>
      <div className="mb-4 flex gap-2">
        {(['open', 'past'] as const).map((w) => (
          <Button
            key={w}
            size="sm"
            variant={which === w ? 'primary' : 'secondary'}
            aria-pressed={which === w}
            onClick={() => setWhich(w)}
          >
            {t(`bakery.which.${w}`)}
          </Button>
        ))}
      </div>
      <QueryView query={orders}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              title={t('kitchen.none')}
              body={t(isKitchen ? 'kitchen.none_kitchen' : 'kitchen.none_body')}
            />
          ) : (
            <>
              {which === 'open' && <SendAll orders={rows} />}
              <ul className="grid gap-3 lg:grid-cols-2">
                {rows.map((o) => (
                  <Order key={o.id} order={o} />
                ))}
              </ul>
            </>
          )
        }
      </QueryView>
    </>
  )
}

/** A morning with many branches: send everything as it was asked for, then change only the exceptions one by one. */
function SendAll({ orders }: { orders: InternalOrder[] }) {
  const t = useT('segments')
  const fail = useFail()
  const { branch } = useSession()
  const send = useAction(groupsApi.send, { refreshes: REFRESH })
  const [asking, setAsking] = useState(false)
  const [sending, setSending] = useState(false)
  const waiting = orders.filter((o) => o.kitchenBranchId === branch.id && o.status === 'requested')
  if (waiting.length < 2) return null
  const sendEach = async () => {
    setSending(true)
    try {
      for (const o of waiting) {
        await send.mutateAsync({
          params: { id: o.id },
          body: { lines: o.lines.map((l) => ({ itemId: l.itemId, qty: l.qty })) },
        })
      }
      setAsking(false)
    } catch (error) {
      fail(error)
    } finally {
      setSending(false)
    }
  }
  return (
    <div className="mb-3">
      <Button variant="secondary" onClick={() => setAsking(true)}>
        {t('kitchen.send_all', { count: waiting.length })}
      </Button>
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        onConfirm={sendEach}
        title={t('kitchen.send_all', { count: waiting.length })}
        body={t('kitchen.send_all_body')}
        action={t('kitchen.send')}
        busy={sending}
      />
    </div>
  )
}

function Order({ order }: { order: InternalOrder }) {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const branchName = useBranchName()
  const fail = useFail()
  const { branch } = useSession()
  const [sent, setSent] = useState<Record<string, number | null>>({})
  const send = useAction(groupsApi.send, { refreshes: REFRESH })
  const status = useAction(groupsApi.setStatus, { refreshes: REFRESH })
  const toSend = order.kitchenBranchId === branch.id && order.status === 'requested'
  const mine = order.fromBranchId === branch.id
  return (
    <li className="grid content-start gap-2 rounded-card border border-line bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="font-semibold">
          {t('kitchen.order_of', { number: order.number, branch: branchName(order.fromBranchId) })}
          <span className="block font-normal text-ink-soft">
            {t('kitchen.needed', { day: format.date(order.needDay) })}
          </span>
        </p>
        <Badge tone={TONES[order.status]}>{t(`kitchen.status.${order.status}`)}</Badge>
      </div>
      <ul className="grid gap-2">
        {order.lines.map((l) => (
          <li key={l.itemId} className="flex items-end justify-between gap-3">
            <span>
              <bdi>
                {format.number((l.sentQty ?? l.qty) / 1_000)} {l.unit}
              </bdi>{' '}
              · <bdi>{name(l)}</bdi>
              {l.sentQty !== null && l.sentQty !== l.qty && (
                <span className="text-warn">
                  {' '}
                  ({t('kitchen.asked', { count: format.number(l.qty / 1_000) })})
                </span>
              )}
            </span>
            {toSend && (
              <div className="w-28">
                <CountField
                  label={t('kitchen.sending', { name: name(l) })}
                  value={l.itemId in sent ? (sent[l.itemId] ?? null) : l.qty / 1_000}
                  onChange={(v) => setSent((s) => ({ ...s, [l.itemId]: v }))}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      {order.note && <p>{order.note}</p>}
      <p className="text-sm text-ink-soft">{t('kitchen.value', { amount: format.money(order.totalFils) })}</p>
      <div className="flex flex-wrap gap-2">
        {toSend && (
          <Button
            busy={send.isPending}
            onClick={() =>
              send.mutate(
                {
                  params: { id: order.id },
                  body: {
                    lines: order.lines.map((l) => ({
                      itemId: l.itemId,
                      qty: l.itemId in sent ? (sent[l.itemId] ?? 0) * 1_000 : l.qty,
                    })),
                  },
                },
                { onError: fail },
              )
            }
          >
            {t('kitchen.send')}
          </Button>
        )}
        {mine && order.status === 'sent' && (
          <Button
            onClick={() =>
              status.mutate({ params: { id: order.id }, body: { status: 'received' } }, { onError: fail })
            }
          >
            {t('kitchen.received')}
          </Button>
        )}
        {mine && order.status === 'requested' && (
          <Button
            variant="quiet"
            onClick={() =>
              status.mutate({ params: { id: order.id }, body: { status: 'cancelled' } }, { onError: fail })
            }
          >
            {t('bakery.cancel')}
          </Button>
        )}
      </div>
    </li>
  )
}

function Plan() {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const branchName = useBranchName()
  const [day, setDay] = useState(() => addDays(todayDate(), 1))
  const plan = useApi(groupsApi.plan, { query: { day }, live: ['segments'] })
  return (
    <div className="grid gap-4 lg:max-w-2xl">
      <div className="flex flex-wrap items-end gap-3" data-no-print>
        <div className="w-52">
          <TextField
            label={t('day')}
            type="date"
            value={day}
            onChange={(e) => e.target.value && setDay(e.target.value)}
          />
        </div>
        <PrintButton />
      </div>
      <QueryView query={plan}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('bakery.nothing_to_make')} />
          ) : (
            <ul className="rounded-card border border-line bg-surface">
              {rows.map((r) => (
                <li key={r.itemId} className="border-b border-line px-4 py-3 last:border-0">
                  <p className="text-lg font-semibold">
                    <bdi>
                      {format.number(r.qty / 1_000)} {r.unit}
                    </bdi>{' '}
                    · <bdi>{name(r)}</bdi>
                  </p>
                  <p className="text-ink-soft">
                    {r.branches
                      .map((b) => `${branchName(b.branchId)}: ${format.number(b.qty / 1_000)}`)
                      .join(' · ')}
                  </p>
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </div>
  )
}

function OrderForm({ items, onClose }: { items: SupplyItem[]; onClose: () => void }) {
  const t = useT('segments')
  const name = useLocalName()
  const fail = useFail()
  const [id] = useState(newId)
  const [day, setDay] = useState(() => addDays(todayDate(), 1))
  const [note, setNote] = useState('')
  const [qty, setQty] = useState<Record<string, number | null>>({})
  const order = useAction(groupsApi.order, { refreshes: REFRESH, onDone: onClose })
  const lines = Object.entries(qty).flatMap(([itemId, n]) => (n ? [{ itemId, qty: n * 1_000 }] : []))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    order.mutate({ params: { id }, body: { needDay: day, note, lines } }, { onError: fail })
  }
  const active = items.filter((i) => i.active)
  return (
    <Dialog open onClose={onClose} title={t('kitchen.new')} kind="panel">
      <form onSubmit={submit} className="grid gap-3">
        <TextField
          label={t('kitchen.needed_on')}
          type="date"
          required
          value={day}
          onChange={(e) => setDay(e.target.value)}
        />
        {active.length === 0 && <p>{t('kitchen.no_items')}</p>}
        {active.map((i) => (
          <CountField
            key={i.id}
            label={`${name(i)} (${i.unit})`}
            value={qty[i.id] ?? null}
            onChange={(v) => setQty((q) => ({ ...q, [i.id]: v }))}
          />
        ))}
        <TextField label={t('catering.note')} value={note} onChange={(e) => setNote(e.target.value)} />
        <Button type="submit" size="lg" busy={order.isPending} disabled={lines.length === 0}>
          {t('kitchen.place')}
        </Button>
      </form>
    </Dialog>
  )
}

function Setup({ setup }: { setup: KitchenSetup }) {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const fail = useFail()
  const { me } = useSession()
  const [editing, setEditing] = useState<SupplyItem | 'new' | null>(null)
  const choose = useAction(groupsApi.setKitchen, {
    refreshes: [groupsApi.kitchen],
    onDone: () => toast('done', t('common:saved')),
  })
  return (
    <div className="grid gap-4 lg:max-w-2xl">
      <Card title={t('kitchen.which')}>
        <SelectField
          label={t('kitchen.which')}
          value={setup.kitchenBranchId ?? ''}
          placeholder={t('none')}
          onChange={(e) =>
            choose.mutate({ body: { kitchenBranchId: e.target.value || null } }, { onError: fail })
          }
          options={me.branches.map((b) => ({ value: b.id, label: name(b) }))}
        />
      </Card>
      <Card
        title={t('kitchen.items')}
        actions={
          <Button size="sm" onClick={() => setEditing('new')}>
            {t('kitchen.add_item')}
          </Button>
        }
      >
        {setup.items.length === 0 ? (
          <p className="text-ink-soft">{t('kitchen.no_items')}</p>
        ) : (
          <ul className="grid gap-2">
            {setup.items.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3">
                <span>
                  {name(i)} ·{' '}
                  {t('kitchen.per_unit', { amount: format.money(i.transferPriceFils), unit: i.unit })}
                  {!i.active && <Badge>{t('off')}</Badge>}
                </span>
                <Button size="sm" variant="secondary" onClick={() => setEditing(i)}>
                  {t('edit')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {editing && (
        <ItemForm
          start={editing === 'new' ? null : editing}
          ingredients={setup.ingredients}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}

function ItemForm({
  start,
  ingredients,
  onClose,
}: {
  start: SupplyItem | null
  ingredients: KitchenSetup['ingredients']
  onClose: () => void
}) {
  const localName = useLocalName()
  const [ingredientId, setIngredient] = useState(start?.ingredientId ?? '')
  const [holds, setHolds] = useState<number | null>(start?.unitQty ? start.unitQty / 1_000 : null)
  const base = ingredients.find((i) => i.id === ingredientId)?.baseUnit ?? 'g'
  const t = useT('segments')
  const fail = useFail()
  const [id] = useState(() => start?.id ?? newId())
  const [name, setName] = useState(start?.name ?? '')
  const [nameAr, setNameAr] = useState(start?.nameAr ?? '')
  const [unit, setUnit] = useState(start?.unit ?? '')
  const [price, setPrice] = useState<Fils | null>(start?.transferPriceFils ?? null)
  const [active, setActive] = useState(start?.active ?? true)
  const save = useAction(groupsApi.saveItem, { refreshes: [groupsApi.kitchen], onDone: onClose })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(
      {
        params: { id },
        body: {
          name,
          nameAr,
          unit,
          transferPriceFils: price ?? 0,
          active,
          ingredientId: ingredientId || null,
          unitQty: ingredientId && holds ? holds * 1_000 : null,
        },
      },
      { onError: fail },
    )
  }
  return (
    <Dialog open onClose={onClose} title={t(start ? 'edit' : 'kitchen.add_item')}>
      <form onSubmit={submit} className="grid gap-3">
        <TextField label={t('name_en')} required value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label={t('name_ar')}
          dir="rtl"
          value={nameAr}
          onChange={(e) => setNameAr(e.target.value)}
        />
        <TextField
          label={t('kitchen.unit')}
          hint={t('kitchen.unit_hint')}
          required
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
        />
        <MoneyField label={t('kitchen.price')} value={price} onChange={setPrice} />
        <SelectField
          label={t('kitchen.ingredient')}
          hint={t('kitchen.ingredient_hint')}
          value={ingredientId}
          placeholder={t('none')}
          onChange={(e) => setIngredient(e.target.value)}
          options={ingredients.map((i) => ({ value: i.id, label: localName(i) }))}
        />
        {ingredientId && <CountField label={t(`kitchen.holds.${base}`)} value={holds} onChange={setHolds} />}
        <CheckboxField label={t('in_use')} checked={active} onChange={setActive} />
        <Button
          type="submit"
          busy={save.isPending}
          disabled={!name.trim() || !unit.trim() || price === null || (!!ingredientId && !holds)}
        >
          {t('common:save')}
        </Button>
      </form>
    </Dialog>
  )
}
