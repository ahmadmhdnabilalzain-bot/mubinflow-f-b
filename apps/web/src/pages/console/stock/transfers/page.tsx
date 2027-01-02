import { stockApi, type Transfer } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { type Refusal, RefusalFields } from '@/features/stock/refusal'
import { QtyField, useUnits } from '@/features/stock/units'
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
  IconButton,
  PageHeader,
  QueryView,
  SelectField,
  useErrorText,
  useToast,
} from '@/shared/ui'

export default function TransfersPage() {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const { me, branch } = useSession()
  const [adding, setAdding] = useState(false)
  const transfers = useApi(stockApi.transfers, { live: ['stock'] })
  const branchName = (id: string) => {
    const b = me.branches.find((x) => x.id === id)
    return b ? name(b) : ''
  }
  const flat = (transfers.data ?? []).flatMap((tr) => tr.lines.map((l) => ({ tr, l })))
  return (
    <>
      <PageHeader
        title={t('transfers.title')}
        intro={t('transfers.intro')}
        actions={
          <>
            <ExportButton
              fileName="transfers"
              rows={flat}
              columns={[
                { header: t('transfers.number'), kind: 'number', value: (r) => r.tr.number },
                { header: t('transfers.from'), value: (r) => branchName(r.tr.fromBranchId) },
                { header: t('transfers.to'), value: (r) => branchName(r.tr.toBranchId) },
                { header: t('ingredient.name'), value: (r) => name(r.l) },
                { header: t('transfers.sent'), kind: 'number', value: (r) => (r.l.sentQty ?? 0) / 1_000 },
                {
                  header: t('transfers.received'),
                  kind: 'number',
                  value: (r) => (r.l.receivedQty ?? 0) / 1_000,
                },
                { header: t('ingredient.unit'), value: (r) => t(`base.${r.l.baseUnit}`) },
              ]}
            />
            {me.branches.length > 1 && (
              <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
                {t('transfers.add')}
              </Button>
            )}
          </>
        }
      />
      <QueryView query={transfers}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState
              title={t('transfers.empty')}
              body={me.branches.length > 1 ? t('transfers.empty_body') : t('transfers.one_branch')}
            />
          ) : (
            <div className="grid gap-4">
              <Plan list={list.filter((x) => x.status === 'requested' && x.fromBranchId === branch.id)} />
              {list.map((transfer) => (
                <One
                  key={`${transfer.id}:${transfer.status}`}
                  transfer={transfer}
                  from={branchName(transfer.fromBranchId)}
                  to={branchName(transfer.toBranchId)}
                  date={format.date(transfer.createdAt)}
                />
              ))}
            </div>
          )
        }
      </QueryView>
      {adding && <New onClose={() => setAdding(false)} />}
    </>
  )
}

/** For a central kitchen: everything the other branches asked for, added up, so it can be prepared in one go. */
function Plan({ list }: { list: Transfer[] }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  if (list.length === 0) return null
  const totals = Map.groupBy(
    list.flatMap((x) => x.lines),
    (l) => l.ingredientId,
  )
  return (
    <Card title={t('transfers.plan')}>
      <ul className="grid gap-1">
        {[...totals.values()].map((lines) => {
          const first = lines[0]
          if (!first) return null
          return (
            <li key={first.ingredientId} className="flex justify-between gap-3">
              <span>{name(first)}</span>
              <bdi className="num font-medium">
                {format.qty(
                  lines.reduce((s, l) => s + (l.requestedQty ?? 0), 0),
                  first.baseUnit,
                )}
              </bdi>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function One({ transfer, from, to, date }: { transfer: Transfer; from: string; to: string; date: string }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const units = useUnits()
  const errorText = useErrorText('stock')
  const { branch } = useSession()
  const sending = transfer.status === 'requested' && transfer.fromBranchId === branch.id
  const receiving = transfer.status === 'sent' && transfer.toBranchId === branch.id
  // The sender calls sent goods back; the branch they go to refuses them.
  const cancellable = transfer.status === 'requested' || transfer.status === 'sent'
  const [qty, setQty] = useState<Record<string, number | null>>(
    Object.fromEntries(transfer.lines.map((l) => [l.ingredientId, sending ? l.requestedQty : l.sentQty])),
  )
  const [refusing, setRefusing] = useState(false)
  const [refusal, setRefusal] = useState<Refusal>({ reason: '', photoFileIds: [] })
  const short = transfer.lines.some((l) => (qty[l.ingredientId] ?? 0) < (l.sentQty ?? 0))
  const move = useAction(stockApi.moveTransfer, {
    refreshes: [stockApi.transfers, stockApi.list],
    onDone: () => setRefusing(false),
  })
  const act = (action: 'send' | 'receive' | 'cancel') =>
    move.mutate({
      params: { id: transfer.id },
      body: {
        action,
        lines: transfer.lines.map((l) => ({ ingredientId: l.ingredientId, qty: qty[l.ingredientId] ?? 0 })),
        reason: refusal.reason.trim() || null,
        photoFileIds: refusal.photoFileIds,
      },
    })
  return (
    <Card
      title={t('transfers.heading', { number: transfer.number, from, to })}
      actions={
        <Badge
          tone={transfer.status === 'sent' ? 'warn' : transfer.status === 'received' ? 'good' : 'neutral'}
        >
          {t(`transfers.is.${transfer.status}`)}
        </Badge>
      }
    >
      <p className="mb-3 text-sm text-ink-soft">{date}</p>
      <ul className="grid gap-3">
        {transfer.lines.map((l) => {
          const shown = (v: number | null) => (v === null ? '–' : format.qty(v, l.baseUnit))
          return (
            <li key={l.ingredientId} className="flex flex-wrap items-end justify-between gap-3">
              <span>
                {name(l)}
                <span className="block text-sm text-ink-soft">
                  {transfer.status === 'requested' && t('transfers.asked', { qty: shown(l.requestedQty) })}
                  {transfer.status === 'sent' && t('transfers.was_sent', { qty: shown(l.sentQty) })}
                  {transfer.status === 'received' &&
                    t('transfers.both', { sent: shown(l.sentQty), received: shown(l.receivedQty) })}
                </span>
              </span>
              {(sending || receiving) && (
                <QtyField
                  className="w-56"
                  label={`${sending ? t('transfers.send_qty') : t('transfers.received_qty')}: ${name(l)}`}
                  hideLabel
                  value={qty[l.ingredientId] ?? null}
                  units={units({ baseUnit: l.baseUnit })}
                  onChange={(v) => setQty((q) => ({ ...q, [l.ingredientId]: v }))}
                />
              )}
            </li>
          )
        })}
      </ul>
      {transfer.refusal && (
        <div className="mt-3 grid gap-2 rounded-card border border-line p-3">
          <p className="font-medium">
            {t('transfers.refused_because', {
              who: transfer.refusal.byName ?? to,
              reason: transfer.refusal.reason || '–',
            })}
          </p>
          <div className="flex flex-wrap gap-2">
            {transfer.refusal.photoFileIds.map((id, i) => (
              <a key={id} href={fileUrl(id)} target="_blank" rel="noreferrer">
                <img
                  src={fileUrl(id, 160)}
                  alt={t('transfers.photo', { number: i + 1 })}
                  className="size-24 rounded-card border border-line object-cover"
                />
              </a>
            ))}
          </div>
        </div>
      )}
      {receiving && short && !refusing && (
        <div className="mt-4">
          <RefusalFields value={refusal} onChange={setRefusal} />
        </div>
      )}
      {refusing && (
        <Dialog
          open
          onClose={() => setRefusing(false)}
          title={t('transfers.refuse')}
          description={t('transfers.refuse_intro', { branch: from })}
          footer={
            <Button
              size="lg"
              variant="danger"
              busy={move.isPending}
              disabled={!refusal.reason.trim()}
              onClick={() => act('cancel')}
            >
              {t('transfers.refuse_confirm')}
            </Button>
          }
        >
          <RefusalFields value={refusal} onChange={setRefusal} />
        </Dialog>
      )}
      {move.error && (
        <p role="alert" className="mt-3 text-danger">
          {errorText(move.error)}
        </p>
      )}
      {(sending || receiving || cancellable) && (
        <div className="mt-4 flex flex-wrap gap-2">
          {sending && (
            <Button busy={move.isPending} onClick={() => act('send')}>
              {t('transfers.send')}
            </Button>
          )}
          {receiving && (
            <Button busy={move.isPending} onClick={() => act('receive')}>
              {t('transfers.receive')}
            </Button>
          )}
          {cancellable && (
            <Button variant="quiet" onClick={() => (receiving ? setRefusing(true) : act('cancel'))}>
              {receiving ? t('transfers.refuse') : t('transfers.cancel')}
            </Button>
          )}
        </div>
      )}
    </Card>
  )
}

function New({ onClose }: { onClose: () => void }) {
  const t = useT('stock')
  const name = useLocalName()
  const units = useUnits()
  const toast = useToast()
  const errorText = useErrorText('stock')
  const { me, branch } = useSession()
  const others = me.branches.filter((b) => b.id !== branch.id)
  const choices = useApi(stockApi.choices)
  const [direction, setDirection] = useState<'send' | 'request'>('send')
  const [other, setOther] = useState(others[0]?.id ?? '')
  const [lines, setLines] = useState([{ key: newId(), ingredientId: '', qty: null as number | null }])
  const create = useAction(stockApi.createTransfer, {
    refreshes: [stockApi.transfers, stockApi.list],
    onDone: () => {
      toast('done', t('common:saved'))
      onClose()
    },
  })
  const ready = lines.filter((l) => l.ingredientId && l.qty)
  return (
    <Dialog
      open
      onClose={onClose}
      kind="panel"
      title={t('transfers.add')}
      footer={
        <Button
          disabled={ready.length === 0}
          busy={create.isPending}
          onClick={() =>
            create.mutate({
              body: {
                direction,
                otherBranchId: other,
                lines: ready.map((l) => ({ ingredientId: l.ingredientId, qty: l.qty ?? 0 })),
              },
            })
          }
        >
          {direction === 'send' ? t('transfers.send') : t('transfers.ask')}
        </Button>
      }
    >
      <div className="grid gap-4">
        {create.error && (
          <p role="alert" className="text-danger">
            {errorText(create.error)}
          </p>
        )}
        <SelectField
          label={t('transfers.what')}
          value={direction}
          onChange={(e) => setDirection(e.target.value as 'send' | 'request')}
          options={[
            { value: 'send', label: t('transfers.direction_send') },
            { value: 'request', label: t('transfers.direction_request') },
          ]}
        />
        <SelectField
          label={t('transfers.other')}
          value={other}
          onChange={(e) => setOther(e.target.value)}
          options={others.map((b) => ({ value: b.id, label: name(b) }))}
        />
        {lines.map((line, i) => {
          const ingredient = choices.data?.ingredients.find((x) => x.id === line.ingredientId)
          const set = (change: Partial<typeof line>) =>
            setLines(lines.map((l, j) => (j === i ? { ...l, ...change } : l)))
          return (
            <div key={line.key} className="grid gap-2 rounded-card border border-line p-3">
              <div className="flex items-end gap-2">
                <SelectField
                  className="flex-1"
                  label={t('recipe.ingredient')}
                  value={line.ingredientId}
                  onChange={(e) => set({ ingredientId: e.target.value, qty: null })}
                  placeholder={t('recipe.choose')}
                  options={(choices.data?.ingredients ?? []).map((x) => ({ value: x.id, label: name(x) }))}
                />
                <IconButton
                  label={t('common:delete')}
                  disabled={lines.length === 1}
                  onClick={() => setLines(lines.filter((_, j) => j !== i))}
                >
                  <Trash2 className="size-4.5" aria-hidden />
                </IconButton>
              </div>
              {ingredient && (
                <QtyField
                  key={line.ingredientId}
                  label={t('log.amount')}
                  value={line.qty}
                  units={units(ingredient)}
                  onChange={(qty) => set({ qty })}
                />
              )}
            </div>
          )
        })}
        <Button
          variant="quiet"
          className="justify-self-start"
          icon={<Plus className="size-4" aria-hidden />}
          onClick={() => setLines([...lines, { key: newId(), ingredientId: '', qty: null }])}
        >
          {t('recipe.add_line')}
        </Button>
      </div>
    </Dialog>
  )
}
