import {
  bakeryApi,
  type CakeOrder,
  catalogApi,
  type Markdown,
  type ProductionRow,
} from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useSession } from '@/entities/session'
import { readDraft } from '@/features/segments/cake-draft.ts'
import { CakeForm } from '@/features/segments/cake-form.tsx'
import { CountField, ItemPicker, todayDate } from '@/features/segments/common.tsx'
import { useQuantity } from '@/features/segments/quantity.ts'
import { fileUrl, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ExportButton,
  LinkButton,
  PageHeader,
  PrintButton,
  QueryView,
  Tabs,
  TextField,
  Toggle,
  useErrorText,
  useToast,
} from '@/shared/ui'

const REFRESH = [bakeryApi.orders, bakeryApi.production]

export default function BakeryPage() {
  const t = useT('segments')
  const [tab, setTab] = useState('orders')
  const [editing, setEditing] = useState<CakeOrder | 'new' | null>(null)
  const may = useSession().can('segments.setup')
  return (
    <>
      <PageHeader
        title={t('bakery.title')}
        intro={t('bakery.intro')}
        actions={
          <>
            <Button onClick={() => setEditing('new')}>{t('bakery.new_order')}</Button>
            <LinkButton to="/pos/weigh" variant="secondary">
              {t('weigh.title')}
            </LinkButton>
          </>
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'orders', label: t('bakery.orders'), content: <Orders onEdit={setEditing} /> },
          { key: 'production', label: t('bakery.production'), content: <Production /> },
          ...(may ? [{ key: 'markdown', label: t('bakery.markdown'), content: <MarkdownSettings /> }] : []),
        ]}
      />
      {!editing && readDraft(null) && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-card border-2 border-warn bg-warn-soft p-3"
        >
          <p className="me-auto font-semibold">{t('bakery.unsaved')}</p>
          <Button size="lg" onClick={() => setEditing('new')}>
            {t('bakery.resume')}
          </Button>
        </div>
      )}
      {editing && <CakeForm start={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function Orders({ onEdit }: { onEdit: (order: CakeOrder | 'new') => void }) {
  const t = useT('segments')
  const [which, setWhich] = useState<'open' | 'past'>('open')
  const orders = useApi(bakeryApi.orders, { query: { which }, live: ['segments'] })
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
      {which === 'open' && <Online />}
      <QueryView query={orders}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState
              title={t('bakery.none')}
              body={t('bakery.none_body')}
              action={<Button onClick={() => onEdit('new')}>{t('bakery.new_order')}</Button>}
            />
          ) : (
            <ul className="grid gap-3 lg:grid-cols-2">
              {rows.map((o) => (
                <Order key={o.id} order={o} onEdit={() => onEdit(o)} />
              ))}
            </ul>
          )
        }
      </QueryView>
    </>
  )
}

/** Guests' own orders by phone and web for a later day: the baker sees them days ahead. */
function Online() {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const quantity = useQuantity()
  const orders = useApi(bakeryApi.online, { live: ['segments', 'ordering'] })
  if (!orders.data?.length) return null
  return (
    <section className="mb-4 grid gap-2" aria-label={t('bakery.online')}>
      <h2 className="font-semibold">{t('bakery.online')}</h2>
      <ul className="grid gap-3 lg:grid-cols-2">
        {orders.data.map((o) => (
          <li key={o.orderId} className="rounded-card border border-line bg-surface p-4">
            <p className="font-semibold">{t('bakery.order_of', { number: o.number, name: o.name ?? '' })}</p>
            <p className="text-ink-soft">{format.dateTime(o.dueAt)}</p>
            <ul>
              {o.lines.map((l) => (
                <li key={`${l.menuItemId}${l.qty}${l.name}`}>
                  {quantity(l)} × {name(l)}
                </li>
              ))}
            </ul>
            {o.note && <p dir="auto">{o.note}</p>}
          </li>
        ))}
      </ul>
    </section>
  )
}

const TONES = { ordered: 'info', ready: 'good', collected: 'neutral', cancelled: 'danger' } as const

function Order({ order, onEdit }: { order: CakeOrder; onEdit: () => void }) {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const quantity = useQuantity()
  const navigate = useNavigate()
  const toast = useToast()
  const errorText = useErrorText('segments')
  const onError = (e: unknown) => toast('error', errorText(e))
  const status = useAction(bakeryApi.setStatus, { refreshes: REFRESH })
  const collect = useAction(bakeryApi.collect, { refreshes: REFRESH })
  const open = order.status === 'ordered' || order.status === 'ready'
  const [calling, setCalling] = useState(false)
  return (
    <li className="grid content-start gap-2 rounded-card border border-line bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold">{t('bakery.order_of', { number: order.number, name: order.name })}</p>
          <p className="text-ink-soft">
            {format.date(order.dueDay)}
            {order.dueTime && (
              <>
                {' · '}
                <bdi dir="ltr">{order.dueTime}</bdi>
              </>
            )}
            {order.phone && (
              <>
                {' · '}
                <span dir="ltr">{order.phone}</span>
              </>
            )}
          </p>
        </div>
        <Badge tone={TONES[order.status]}>{t(`bakery.status.${order.status}`)}</Badge>
      </div>
      <ul>
        {order.lines.map((l) => (
          <li key={`${l.menuItemId}${l.options.map((o) => o.optionId).join()}`}>
            {quantity(l)} × {name(l)}
            {l.options.length > 0 && (
              <span className="text-ink-soft"> · {l.options.map(name).join(t('ordering:list_comma'))}</span>
            )}
          </li>
        ))}
      </ul>
      {order.designNote && (
        <p className="whitespace-pre-line" dir="auto">
          {order.designNote}
        </p>
      )}
      {order.photoFileId && (
        <a href={fileUrl(order.photoFileId)} target="_blank" rel="noreferrer">
          <img
            src={fileUrl(order.photoFileId, 320)}
            alt={t('bakery.photo')}
            className="max-h-36 rounded-card"
          />
        </a>
      )}
      <p className="text-sm text-ink-soft">
        {t('bakery.money', {
          total: format.money(order.estimateFils),
          deposit: format.money(order.depositFils),
        })}
      </p>
      {open && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            busy={collect.isPending}
            onClick={() =>
              order.checkId
                ? navigate(`/pos/pay/${order.checkId}`)
                : collect.mutate(
                    { params: { id: order.id } },
                    { onSuccess: (r) => navigate(`/pos/pay/${r.checkId}`), onError },
                  )
            }
          >
            {t('bakery.collect')}
          </Button>
          {order.status === 'ready' && !order.checkId && (
            <Button size="sm" variant="secondary" onClick={onEdit}>
              {t('edit')}
            </Button>
          )}
          {order.status === 'ordered' && !order.checkId && (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  status.mutate({ params: { id: order.id }, body: { status: 'ready' } }, { onError })
                }
              >
                {t('bakery.made')}
              </Button>
              <Button size="sm" variant="secondary" onClick={onEdit}>
                {t('edit')}
              </Button>
            </>
          )}
          {!order.checkId && (
            <Button size="sm" variant="quiet" onClick={() => setCalling(true)}>
              {t('bakery.cancel')}
            </Button>
          )}
        </div>
      )}
      {calling && (
        <Dialog
          open
          onClose={() => setCalling(false)}
          title={t('bakery.call_off_title', { number: order.number })}
        >
          <div className="grid gap-3">
            <p>
              {order.depositFils > 0
                ? t('bakery.call_off_owed', { amount: format.money(order.depositFils), name: order.name })
                : t('bakery.call_off_body', { name: order.name })}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => setCalling(false)}>
                {t('common:cancel')}
              </Button>
              <Button
                variant="danger"
                busy={status.isPending}
                onClick={() =>
                  status.mutate(
                    { params: { id: order.id }, body: { status: 'cancelled' } },
                    { onError, onSuccess: () => setCalling(false) },
                  )
                }
              >
                {t('bakery.cancel')}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
      {order.status === 'cancelled' && order.depositFils > 0 && (
        <LinkButton size="sm" variant="secondary" to="/pos/deposits">
          {t('bakery.give_back')}
        </LinkButton>
      )}
    </li>
  )
}

function Production() {
  const t = useT('segments')
  const name = useLocalName()
  const quantity = useQuantity()
  const [day, setDay] = useState(() => addDays(todayDate(), 1))
  const list = useApi(bakeryApi.production, { query: { day }, live: ['segments'] })
  const notes = (r: ProductionRow) =>
    r.notes
      .map(
        (n) =>
          `${n.online ? t('bakery.online_short', { number: n.orderNumber }) : `#${n.orderNumber}`}${n.note ? `: ${n.note}` : ''}`,
      )
      .join(' · ')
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
      <QueryView query={list}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('bakery.nothing_to_make')} />
          ) : (
            <>
              <ul className="rounded-card border border-line bg-surface">
                {rows.map((r) => (
                  <li key={r.menuItemId} className="border-b border-line px-4 py-3 last:border-0">
                    <p className="text-lg font-semibold">
                      {quantity(r)} × {name(r)}
                    </p>
                    {r.notes.length > 0 && (
                      <p className="text-ink-soft" dir="auto">
                        {notes(r)}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
              <div>
                <ExportButton
                  fileName={`production-${day}`}
                  rows={rows}
                  columns={[
                    { header: t('catering.item'), value: name },
                    { header: t('catering.qty'), value: quantity },
                    { header: t('catering.note'), value: notes },
                  ]}
                />
              </div>
            </>
          )
        }
      </QueryView>
    </div>
  )
}

function MarkdownSettings() {
  const markdown = useApi(bakeryApi.markdown)
  return <QueryView query={markdown}>{(data) => <MarkdownForm start={data} />}</QueryView>
}

function MarkdownForm({ start }: { start: Markdown }) {
  const t = useT('segments')
  const toast = useToast()
  const errorText = useErrorText('segments')
  const [v, setV] = useState(start)
  const save = useAction(bakeryApi.saveMarkdown, {
    refreshes: [bakeryApi.markdown],
    onDone: () => toast('done', t('common:saved')),
  })
  return (
    <Card title={t('bakery.markdown')} className="lg:max-w-xl">
      <div className="grid gap-3">
        <p className="text-ink-soft">{t('bakery.markdown_hint')}</p>
        <Toggle label={t('bakery.markdown_on')} checked={v.on} onChange={(on) => setV({ ...v, on })} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('bakery.from')}
            type="time"
            value={v.from}
            onChange={(e) => e.target.value && setV({ ...v, from: e.target.value })}
          />
          <CountField
            label={t('bakery.percent')}
            value={v.percent}
            onChange={(p) => setV({ ...v, percent: p ?? 0 })}
          />
        </div>
        <ItemPicker
          label={t('bakery.add_item')}
          value=""
          onChange={(itemId) =>
            itemId && setV((old) => ({ ...old, itemIds: [...new Set([...old.itemIds, itemId])] }))
          }
        />
        <ItemNames
          ids={v.itemIds}
          onRemove={(itemId) => setV({ ...v, itemIds: v.itemIds.filter((x) => x !== itemId) })}
        />
        <Button
          busy={save.isPending}
          disabled={v.percent < 1 || v.percent > 90 || (v.on && v.itemIds.length === 0)}
          onClick={() => save.mutate({ body: v }, { onError: (e) => toast('error', errorText(e)) })}
        >
          {t('common:save')}
        </Button>
      </div>
    </Card>
  )
}

function ItemNames({ ids, onRemove }: { ids: string[]; onRemove: (id: string) => void }) {
  const t = useT('segments')
  const name = useLocalName()
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'counter' } })
  const byId = new Map((menu.data?.items ?? []).map((i) => [i.id, i]))
  return (
    <ul className="flex flex-wrap gap-2">
      {ids.map((id) => {
        const item = byId.get(id)
        return (
          <li key={id}>
            <Button size="sm" variant="secondary" onClick={() => onRemove(id)}>
              {item ? name(item) : '…'} · {t('catering.remove_line')}
            </Button>
          </li>
        )
      })}
    </ul>
  )
}
