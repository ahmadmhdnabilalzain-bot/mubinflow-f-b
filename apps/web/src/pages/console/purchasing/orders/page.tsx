import { type OrderSuggestion, type PurchaseOrder, purchasingApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { useSupplierName } from '@/entities/supplier'
import { BannedReason } from '@/features/purchasing/banned-reason'
import { LicenceWarning } from '@/features/purchasing/licence-warning'
import { packsText, parsePacks } from '@/features/purchasing/lines'
import { useOrderMessage } from '@/features/purchasing/message'
import { PlasticBanWarning } from '@/features/purchasing/plastic-warning'
import { SendButtons, SendState } from '@/features/purchasing/send'
import { SendingSettingsPanel } from '@/features/purchasing/sending-settings'
import { RepeatButton, StandingOrders } from '@/features/purchasing/standing'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { markSeen, seenKeys, useSending } from '@/shared/lib/sending-key.ts'
import {
  AlreadySaved,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ExportButton,
  IconButton,
  MoneyField,
  PageHeader,
  QueryView,
  SavedLately,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

interface Draft {
  supplierId: string
  lines: {
    key: string
    ingredientId: string
    packName: string
    packQty: number
    packs: string
    priceFils: number | null
  }[]
}

const refreshes = [purchasingApi.orders, purchasingApi.suggestions]

export default function OrdersPage() {
  const t = useT('purchasing')
  const supplierName = useSupplierName()
  const name = useLocalName()
  const format = useFormat()
  const { can, branch } = useSession()
  const [draft, setDraft] = useState<Draft | null>(null)
  const orders = useApi(purchasingApi.orders, { live: ['purchasing'] })
  const suggestions = useApi(purchasingApi.suggestions, { live: ['purchasing', 'stock'] })
  const fromSuggestion = (s: OrderSuggestion): Draft => ({
    supplierId: s.supplier?.id ?? '',
    lines: s.lines.map((l) => ({
      key: newId(),
      ingredientId: l.ingredientId,
      packName: l.packName,
      packQty: l.packQty,
      packs: packsText(l.packs),
      priceFils: l.priceFils,
    })),
  })
  return (
    <>
      <PageHeader
        title={t('orders.title')}
        intro={t('orders.intro')}
        actions={
          <>
            <ExportButton
              fileName="purchase-orders"
              rows={orders.data ?? []}
              columns={[
                { header: t('orders.number'), kind: 'number', value: (o) => o.number },
                { header: t('suppliers.one'), value: supplierName },
                { header: t('orders.date'), kind: 'date', value: (o) => o.createdAt },
                { header: t('orders.status'), value: (o) => t(`order_status.${o.status}`) },
                { header: t('orders.total'), kind: 'money', value: (o) => o.totalFils },
              ]}
            />
            {can('purchasing.order') && (
              <Button
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() => setDraft({ supplierId: '', lines: [] })}
              >
                {t('orders.add')}
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-6">
        <Approval />
        <SendingSettingsPanel />
        <StandingOrders />
        <QueryView query={suggestions}>
          {(groups) =>
            groups.length === 0 ? null : (
              <section className="grid gap-3" aria-labelledby="suggested">
                <h2 id="suggested" className="text-lg font-semibold">
                  {t('orders.suggested')}
                </h2>
                {groups.map((g) => (
                  <Card
                    key={g.supplier?.id ?? 'none'}
                    title={g.supplier ? name(g.supplier) : t('orders.no_supplier')}
                    actions={
                      can('purchasing.order') && (
                        <Button size="sm" onClick={() => setDraft(fromSuggestion(g))}>
                          {t('orders.prepare')}
                        </Button>
                      )
                    }
                  >
                    <ul className="grid gap-1">
                      {g.lines.map((l) => (
                        <li key={l.ingredientId} className="flex flex-wrap justify-between gap-x-3">
                          <span>
                            {name(l)}
                            <span className="text-sm text-ink-soft">
                              {' '}
                              {t('orders.have', {
                                have: format.qty(l.onHandQty, l.baseUnit),
                                level: format.qty(l.reorderQty, l.baseUnit),
                              })}
                            </span>
                          </span>
                          <bdi className="num">
                            {t('orders.packs', { count: format.number(l.packs / 1_000), pack: l.packName })}
                          </bdi>
                          {l.why && (
                            <span className="w-full text-sm text-ink-soft">
                              {l.why.chosen
                                ? t(`orders.why.${l.why.chosen}`)
                                : l.why.suppliers === 1
                                  ? t('orders.why.only')
                                  : l.why.nextMorePercent
                                    ? t('orders.why.cheapest', {
                                        count: l.why.suppliers,
                                        next: name({ name: l.why.nextName ?? '', nameAr: l.why.nextNameAr }),
                                        percent: l.why.nextMorePercent,
                                      })
                                    : t('orders.why.same', { count: l.why.suppliers })}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                    {g.supplier && g.totalFils < g.supplier.minOrderFils && (
                      <p className="mt-2 text-sm text-warn">
                        {t('orders.under_minimum', { amount: format.money(g.supplier.minOrderFils) })}
                      </p>
                    )}
                  </Card>
                ))}
              </section>
            )
          }
        </QueryView>
        <QueryView query={orders}>
          {(list) =>
            list.length === 0 ? (
              <EmptyState title={t('orders.empty')} body={t('orders.empty_body')} />
            ) : (
              <div className="grid gap-3">
                {list.map((order) => (
                  <One key={order.id} order={order} from={name(branch)} />
                ))}
              </div>
            )
          }
        </QueryView>
      </div>
      {draft && <NewOrder draft={draft} onClose={() => setDraft(null)} />}
    </>
  )
}

function Approval() {
  const t = useT('purchasing')
  const toast = useToast()
  const { can } = useSession()
  const settings = useApi(purchasingApi.settings)
  const [value, setValue] = useState<number | null | undefined>(undefined)
  const [percent, setPercent] = useState<string | undefined>(undefined)
  const save = useAction(purchasingApi.saveSettings, {
    refreshes: [purchasingApi.settings],
    onDone: () => toast('done', t('common:saved')),
  })
  if (!can('purchasing.approve_order') || !settings.data) return null
  const shown = value === undefined ? settings.data.approvalAboveFils : value
  const saved = settings.data.billAboveOrderPercent
  const typed = percent ?? (saved === null ? '' : String(saved))
  return (
    <details className="rounded-card border border-line bg-surface p-4">
      <summary className="cursor-pointer font-medium">{t('approval.title')}</summary>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <MoneyField label={t('approval.above')} value={shown} onChange={setValue} />
        <TextField
          label={t('approval.bill_above')}
          inputMode="numeric"
          dir="ltr"
          value={typed}
          onChange={(e) => setPercent(e.target.value.replace(/\D/g, '').slice(0, 3))}
        />
        <Button
          busy={save.isPending}
          onClick={() =>
            save.mutate({
              body: { approvalAboveFils: shown, billAboveOrderPercent: typed === '' ? null : Number(typed) },
            })
          }
        >
          {t('common:save')}
        </Button>
        <p className="w-full text-sm text-ink-soft">{t('approval.hint')}</p>
        <p className="w-full text-sm text-ink-soft">{t('approval.bill_hint')}</p>
      </div>
    </details>
  )
}

function One({ order, from }: { order: PurchaseOrder; from: string }) {
  const t = useT('purchasing')
  const supplierName = useSupplierName()
  const name = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const { can } = useSession()
  const message = useOrderMessage()
  const move = useAction(purchasingApi.moveOrder, { refreshes })
  const suppliers = useApi(purchasingApi.suppliers)
  const [cancelling, setCancelling] = useState(false)
  const act = (action: 'approve' | 'sent' | 'cancel' | 'close') =>
    move.mutate({ params: { id: order.id }, body: { action } })
  const open = ['awaiting_approval', 'approved', 'sent'].includes(order.status)
  const copy = async () => {
    await navigator.clipboard.writeText(message(order, from))
    toast('done', t('orders.copied'))
  }
  return (
    <Card
      title={t('orders.heading', { number: order.number, supplier: supplierName(order) })}
      actions={
        <Badge
          tone={
            order.status === 'awaiting_approval' ? 'warn' : order.status === 'received' ? 'good' : 'neutral'
          }
        >
          {t(`order_status.${order.status}`)}
        </Badge>
      }
    >
      <p className="text-sm text-ink-soft">
        {format.date(order.createdAt)} <span className="num">{format.money(order.totalFils)}</span>
      </p>
      <ul className="my-2 grid gap-1">
        {order.lines.map((l) => (
          <li key={l.id} className="flex flex-wrap justify-between gap-x-3">
            <span>{name({ name: l.ingredientName, nameAr: l.ingredientNameAr })}</span>
            <bdi className="num">
              {t('orders.packs', { count: format.number(l.packs / 1_000), pack: l.packName })}
            </bdi>
            {[...new Map(l.substitutes.map((x) => [x.name, x])).values()].map((x) => (
              <span key={x.name} className="w-full text-sm text-warn">
                {t('orders.came_instead', { name: name(x) })}
              </span>
            ))}
          </li>
        ))}
      </ul>
      <SendState order={order} />
      {move.error && (
        <p role="alert" className="text-danger">
          {errorText(move.error)}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {order.status === 'awaiting_approval' && can('purchasing.approve_order') && (
          <Button onClick={() => act('approve')}>{t('orders.approve')}</Button>
        )}
        {(order.status === 'approved' || order.status === 'sent') && (
          <>
            {can('purchasing.order') && (
              <SendButtons
                order={order}
                supplier={suppliers.data?.find((s) => s.id === order.supplierId)}
                message={message(order, from)}
              />
            )}
            <Button variant="secondary" onClick={copy}>
              {t('orders.copy')}
            </Button>
            <Link
              className="inline-flex min-h-11 items-center px-2 font-medium text-brand underline"
              to={`/print/purchase-order/${order.id}`}
            >
              {t('orders.print')}
            </Link>
            {order.status === 'approved' && can('purchasing.order') && (
              <Button variant="secondary" onClick={() => act('sent')}>
                {t('orders.mark_sent')}
              </Button>
            )}
          </>
        )}
        {order.status === 'partly_received' && can('purchasing.order') && (
          <Button variant="secondary" onClick={() => act('close')}>
            {t('orders.close')}
          </Button>
        )}
        {order.status !== 'cancelled' && can('purchasing.order') && <RepeatButton order={order} />}
        {open && can('purchasing.order') && (
          <Button variant="quiet" onClick={() => setCancelling(true)}>
            {t('orders.cancel')}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={cancelling}
        onClose={() => setCancelling(false)}
        title={t('orders.cancel')}
        body={t('orders.cancel_ask')}
        action={t('orders.cancel')}
        busy={move.isPending}
        onConfirm={() => {
          act('cancel')
          setCancelling(false)
        }}
      />
    </Card>
  )
}

function NewOrder({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const suppliers = useApi(purchasingApi.suppliers)
  const buy = useApi(purchasingApi.ingredients)
  const [supplierId, setSupplier] = useState(draft.supplierId)
  const [lines, setLines] = useState(draft.lines)
  const [expectedOn, setExpected] = useState('')
  const [note, setNote] = useState('')
  const [licenceReason, setLicenceReason] = useState('')
  const [bannedReason, setBannedReason] = useState('')
  const sending = useSending()
  const [changed, setChanged] = useState(false)
  /** Saved the first time, and the form was changed since: say what is there. */
  const [kept, setKept] = useState<PurchaseOrder | null>(null)
  const save = useAction(purchasingApi.createOrder, {
    refreshes,
    onDone: (order) => {
      sending.answered()
      if (order.again && changed) return setKept(order)
      const done = order.status === 'awaiting_approval' ? t('orders.waiting') : t('common:saved')
      toast('done', order.again ? t('common:saved_before', { time: format.dateTime(order.createdAt) }) : done)
      onClose()
    },
  })
  const ready = lines.flatMap((l) => {
    const packs = parsePacks(l.packs)
    return l.ingredientId && packs && l.priceFils !== null
      ? [
          {
            ingredientId: l.ingredientId,
            packName: l.packName,
            packQty: l.packQty,
            packs,
            priceFils: l.priceFils,
          },
        ]
      : []
  })
  const send = (another = false) => {
    const said = {
      supplierId,
      expectedOn: expectedOn || null,
      note: note || null,
      licenceOverride: licenceReason || null,
      bannedOverride: bannedReason || null,
      lines: ready,
    }
    const form = sending.form(said)
    setChanged(form.changed)
    save.mutate({ body: { ...said, sendingKey: form.key, seenKeys: seenKeys(), another } })
  }
  const banned = new Map(buy.data?.banned.map((b) => [b.ingredientId, b]))
  const add = () =>
    setLines([
      ...lines,
      { key: newId(), ingredientId: '', packName: '', packQty: 0, packs: '1', priceFils: null },
    ])
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t('orders.add')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!supplierId || ready.length === 0 || ready.length !== lines.length || kept !== null}
          onClick={() => send()}
        >
          {t('orders.save', {
            amount: format.money(ready.reduce((s, l) => s + Math.round((l.priceFils * l.packs) / 1_000), 0)),
          })}
        </Button>
      }
    >
      <div className="grid gap-4">
        <SavedLately
          error={save.error}
          busy={save.isPending}
          onAnother={() => send(true)}
          onSame={(key) => {
            markSeen(key)
            onClose()
          }}
        />
        {save.error && save.error.code !== 'saved_lately' && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        {kept && (
          <AlreadySaved
            title={t('orders.already', { number: kept.number })}
            lines={kept.lines.map(
              (l) =>
                `${t('orders.packs', { count: l.packs / 1_000, pack: l.packName })}: ${name({ name: l.ingredientName, nameAr: l.ingredientNameAr })}`,
            )}
          />
        )}
        <SelectField
          label={t('suppliers.one')}
          value={supplierId}
          onChange={(e) => {
            const chosen = e.target.value
            setSupplier(chosen)
            setLines((all) =>
              all.map((l) => {
                const asks = buy.data?.ingredients
                  .find((i) => i.id === l.ingredientId)
                  ?.prices.find((p) => p.supplierId === chosen)
                return asks
                  ? { ...l, packName: asks.packName, packQty: asks.packQty, priceFils: asks.priceFils }
                  : l
              }),
            )
          }}
          placeholder={t('choose')}
          options={(suppliers.data ?? [])
            .filter((s) => s.status === 'active')
            .map((s) => ({ value: s.id, label: name(s) }))}
        />
        <BannedReason
          ingredientIds={lines.map((l) => l.ingredientId)}
          banned={buy.data?.banned ?? []}
          reason={bannedReason}
          onReason={setBannedReason}
        />
        <LicenceWarning
          supplierId={supplierId}
          reason={licenceReason}
          onReason={setLicenceReason}
          lapsedSuppliers={buy.data?.lapsedSuppliers ?? []}
        />
        {suppliers.data?.length === 0 && (
          <p className="text-ink-soft">
            <Link className="underline" to="/purchasing/suppliers">
              {t('orders.add_supplier_first')}
            </Link>
          </p>
        )}
        {lines.map((line, i) => {
          const item = buy.data?.ingredients.find((x) => x.id === line.ingredientId)
          const set = (change: Partial<typeof line>) =>
            setLines(lines.map((l, j) => (j === i ? { ...l, ...change } : l)))
          const ban = banned.get(line.ingredientId)
          const standard = item
            ? [
                ...(item.baseUnit === 'g'
                  ? [{ name: t('common:unit.kg'), qty: 1_000_000 }]
                  : item.baseUnit === 'ml'
                    ? [{ name: t('common:unit.l'), qty: 1_000_000 }]
                    : [{ name: t('common:unit.pc'), qty: 1_000 }]),
                ...item.packs,
                ...(line.packName && !item.packs.some((p) => p.name === line.packName)
                  ? [{ name: line.packName, qty: line.packQty }]
                  : []),
              ]
            : []
          const packs = [...new Map(standard.map((p) => [p.name, p])).values()]
          return (
            <div key={line.key} className="grid gap-2 rounded-card border border-line p-3">
              <div className="flex items-end gap-2">
                <SelectField
                  className="flex-1"
                  label={t('ingredient')}
                  value={line.ingredientId}
                  onChange={(e) => {
                    const next = buy.data?.ingredients.find((x) => x.id === e.target.value)
                    const first = next?.packs[0]
                    const asks = next?.prices.find((p) => p.supplierId === supplierId)
                    set({
                      ingredientId: e.target.value,
                      packName:
                        first?.name ??
                        t(
                          `common:unit.${next?.baseUnit === 'g' ? 'kg' : next?.baseUnit === 'ml' ? 'l' : 'pc'}`,
                        ),
                      packQty: first?.qty ?? (next?.baseUnit === 'pc' ? 1_000 : 1_000_000),
                      ...(asks
                        ? { packName: asks.packName, packQty: asks.packQty, priceFils: asks.priceFils }
                        : { priceFils: null }),
                    })
                  }}
                  placeholder={t('choose')}
                  options={(buy.data?.ingredients ?? []).map((x) => ({ value: x.id, label: name(x) }))}
                />
                <IconButton
                  label={t('common:delete')}
                  onClick={() => setLines(lines.filter((_, j) => j !== i))}
                >
                  <Trash2 className="size-4.5" aria-hidden />
                </IconButton>
              </div>
              {ban && <PlasticBanWarning ban={ban} />}
              {item && (
                <div className="grid gap-2 sm:grid-cols-3">
                  <SelectField
                    label={t('pack')}
                    value={line.packName}
                    onChange={(e) =>
                      set({
                        packName: e.target.value,
                        packQty: packs.find((p) => p.name === e.target.value)?.qty ?? line.packQty,
                      })
                    }
                    options={packs.map((p) => ({ value: p.name, label: p.name }))}
                  />
                  <TextField
                    label={t('pack_count')}
                    inputMode="decimal"
                    dir="ltr"
                    value={line.packs}
                    onChange={(e) => set({ packs: e.target.value })}
                  />
                  <MoneyField
                    label={t('pack_price')}
                    value={line.priceFils}
                    onChange={(priceFils) => set({ priceFils })}
                  />
                </div>
              )}
            </div>
          )
        })}
        <Button
          variant="quiet"
          className="justify-self-start"
          icon={<Plus className="size-4" aria-hidden />}
          onClick={add}
        >
          {t('add_line')}
        </Button>
        <TextField
          type="date"
          label={t('orders.expected')}
          value={expectedOn}
          onChange={(e) => setExpected(e.target.value)}
        />
        <TextField label={t('note')} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Dialog>
  )
}
