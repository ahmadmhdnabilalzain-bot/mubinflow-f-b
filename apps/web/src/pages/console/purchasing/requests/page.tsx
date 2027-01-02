import { type PurchaseRequest, purchasingApi, type ResponseOf } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { QtyField, useUnits } from '@/features/stock/units'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

type Ingredients = ResponseOf<typeof purchasingApi.requests>['ingredients']
const refreshes = [purchasingApi.requests, purchasingApi.orders]

export default function RequestsPage() {
  const t = useT('purchasing')
  const data = useApi(purchasingApi.requests, { live: ['purchasing'] })
  return (
    <>
      <PageHeader title={t('requests.title')} intro={t('requests.intro')} />
      <QueryView query={data}>
        {({ requests, ingredients }) => (
          <div className="grid max-w-2xl gap-6">
            <Ask ingredients={ingredients} />
            {requests.length === 0 ? (
              <EmptyState title={t('requests.empty')} body={t('requests.empty_body')} />
            ) : (
              requests.map((r) => <One key={r.id} request={r} />)
            )}
          </div>
        )}
      </QueryView>
    </>
  )
}

interface Row {
  key: string
  ingredientId: string
  qty: number | null
}
const blank = (): Row => ({ key: newId(), ingredientId: '', qty: null })

function Ask({ ingredients }: { ingredients: Ingredients }) {
  const t = useT('purchasing')
  const name = useLocalName()
  const units = useUnits()
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const [rows, setRows] = useState<Row[]>(() => [blank()])
  const [note, setNote] = useState('')
  const send = useAction(purchasingApi.createRequest, {
    refreshes,
    onDone: () => {
      toast('done', t('requests.sent'))
      setRows([blank()])
      setNote('')
    },
  })
  const ready = rows.flatMap((r) =>
    r.ingredientId && r.qty ? [{ ingredientId: r.ingredientId, qty: r.qty }] : [],
  )
  const set = (key: string, change: Partial<Row>) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)))
  return (
    <div className="grid gap-3 rounded-card border border-line bg-surface p-4">
      {send.error && (
        <p role="alert" className="text-danger">
          {errorText(send.error)}
        </p>
      )}
      {rows.map((row) => {
        const item = ingredients.find((i) => i.id === row.ingredientId)
        return (
          <div key={row.key} className="grid gap-2 border-b border-line pb-3 last:border-0">
            <div className="flex items-end gap-2">
              <SelectField
                className="flex-1"
                label={t('ingredient')}
                placeholder={t('choose')}
                value={row.ingredientId}
                onChange={(e) => set(row.key, { ingredientId: e.target.value, qty: null })}
                options={ingredients.map((i) => ({ value: i.id, label: name(i) }))}
              />
              {rows.length > 1 && (
                <IconButton
                  label={t('common:delete')}
                  onClick={() => setRows(rows.filter((r) => r.key !== row.key))}
                >
                  <Trash2 className="size-4.5" aria-hidden />
                </IconButton>
              )}
            </div>
            {item && (
              <QtyField
                key={row.ingredientId}
                large
                label={t('requests.quantity')}
                value={row.qty}
                units={units({ ...item, packs: [], bottleQty: null })}
                onChange={(qty) => set(row.key, { qty })}
              />
            )}
          </div>
        )
      })}
      <Button
        variant="quiet"
        className="justify-self-start"
        icon={<Plus className="size-4" aria-hidden />}
        onClick={() => setRows([...rows, blank()])}
      >
        {t('requests.add')}
      </Button>
      <TextField label={t('note')} value={note} onChange={(e) => setNote(e.target.value)} />
      <Button
        size="lg"
        busy={send.isPending}
        disabled={ready.length === 0}
        onClick={() => send.mutate({ body: { note: note || null, lines: ready } })}
      >
        {t('requests.send')}
      </Button>
    </div>
  )
}

function One({ request }: { request: PurchaseRequest }) {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const errorText = useErrorText('purchasing')
  const { can } = useSession()
  const [declining, setDeclining] = useState(false)
  const [reason, setReason] = useState('')
  const order = useAction(purchasingApi.orderRequest, { refreshes })
  const decline = useAction(purchasingApi.declineRequest, { refreshes })
  const error = order.error ?? decline.error
  return (
    <Card
      title={t('requests.asked_by', { name: request.by ?? '' })}
      actions={
        <Badge tone={request.status === 'open' ? 'warn' : request.status === 'ordered' ? 'good' : 'neutral'}>
          {t(`requests.is.${request.status}`)}
        </Badge>
      }
    >
      <p className="text-sm text-ink-soft">{format.dateTime(request.createdAt)}</p>
      <ul className="my-2 grid gap-1">
        {request.lines.map((l) => (
          <li key={l.ingredientId} className="flex flex-wrap justify-between gap-x-3">
            <span>{name(l)}</span>
            <bdi className="num">{format.qty(l.qty, l.baseUnit)}</bdi>
          </li>
        ))}
      </ul>
      {request.note && <p className="text-sm">{request.note}</p>}
      {request.status === 'ordered' && (
        <p className="text-sm text-ink-soft">
          {t('requests.ordered_as', { numbers: request.orderNumbers.join(', ') })}
        </p>
      )}
      {request.status === 'declined' && (
        <p className="text-sm text-ink-soft">
          {t('requests.declined_by', { name: request.answeredBy ?? '', reason: request.reason ?? '' })}
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {errorText(error)}
        </p>
      )}
      {request.status === 'open' &&
        can('purchasing.order') &&
        (declining ? (
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <TextField
              className="flex-1"
              label={t('requests.reason')}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <Button
              variant="secondary"
              busy={decline.isPending}
              disabled={!reason.trim()}
              onClick={() => decline.mutate({ params: { id: request.id }, body: { reason } })}
            >
              {t('requests.decline')}
            </Button>
          </div>
        ) : (
          <div className="mt-2 flex flex-wrap gap-2">
            <Button busy={order.isPending} onClick={() => order.mutate({ params: { id: request.id } })}>
              {t('requests.order')}
            </Button>
            <Button variant="quiet" onClick={() => setDeclining(true)}>
              {t('requests.decline')}
            </Button>
          </div>
        ))}
    </Card>
  )
}
