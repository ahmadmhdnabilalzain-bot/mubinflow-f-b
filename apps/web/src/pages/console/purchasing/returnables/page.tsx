import { CONTAINER_KINDS, purchasingApi, type ReturnableBoard } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

type Kind = ReturnableBoard['kinds'][number]
type Claim = ReturnableBoard['claims'][number]
type Unrecorded = ReturnableBoard['billsToRecord'][number]
type Ask =
  | { what: 'kind'; kind: Kind | null }
  | { what: 'received' | 'returned' | 'count'; kind: Kind }
  | { what: 'settle'; claim: Claim }

const refreshes = [purchasingApi.returnables, purchasingApi.bills]

export default function ReturnablesPage() {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const { can } = useSession()
  const board = useApi(purchasingApi.returnables, { live: ['purchasing'] })
  const [ask, setAsk] = useState<Ask | null>(null)
  const close = () => setAsk(null)
  return (
    <>
      <PageHeader
        title={t('returnables.title')}
        intro={t('returnables.intro')}
        actions={
          <>
            <ExportButton
              fileName="containers"
              rows={board.data?.kinds ?? []}
              columns={[
                { header: t('returnables.name'), value: name },
                { header: t('returnables.supplier'), value: (k) => k.supplierName },
                { header: t('returnables.held'), kind: 'number', value: (k) => k.heldQty },
                { header: t('returnables.deposit_held'), value: (k) => k.heldFils / 100 },
                { header: t('returnables.since'), kind: 'date', value: (k) => k.oldestOn },
              ]}
            />
            <PrintButton />
            {can('purchasing.suppliers') && (
              <Button
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() => setAsk({ what: 'kind', kind: null })}
              >
                {t('returnables.add')}
              </Button>
            )}
          </>
        }
      />
      <QueryView query={board}>
        {({ kinds, claims, billsToRecord }) =>
          kinds.length === 0 && claims.length === 0 ? (
            <EmptyState title={t('returnables.empty')} body={t('returnables.empty_body')} />
          ) : (
            <div className="grid gap-4">
              {billsToRecord.length > 0 && (
                <Card title={t('returnables.to_record')}>
                  <ul className="grid gap-1">
                    {billsToRecord.map((b) => (
                      <li key={b.billId}>
                        {t('returnables.bill_line', {
                          number: b.number,
                          amount: format.money(b.depositFils - b.recordedFils),
                        })}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              <Table
                caption={t('returnables.held_here')}
                rows={kinds}
                rowKey={(k) => k.id}
                columns={[
                  {
                    key: 'name',
                    header: t('returnables.name'),
                    cell: (k) => (
                      <span className="grid">
                        <span className="font-medium">{name(k)}</span>
                        <span className="text-sm text-ink-soft">{k.supplierName}</span>
                      </span>
                    ),
                  },
                  { key: 'held', header: t('returnables.held'), align: 'end', cell: (k) => k.heldQty },
                  {
                    key: 'deposit',
                    header: t('returnables.deposit_held'),
                    align: 'end',
                    cell: (k) => format.money(k.heldFils),
                  },
                  {
                    key: 'since',
                    header: t('returnables.since'),
                    cell: (k) =>
                      k.oldestOn && (
                        <span className="flex flex-wrap items-center gap-2">
                          {format.date(k.oldestOn)}
                          {k.overdue && <Badge tone="warn">{t('returnables.overdue')}</Badge>}
                        </span>
                      ),
                  },
                  {
                    key: 'actions',
                    header: '',
                    cell: (k) => (
                      <span className="flex flex-wrap justify-end gap-2 print:hidden">
                        {can('purchasing.receive') && (
                          <>
                            <Button variant="secondary" onClick={() => setAsk({ what: 'received', kind: k })}>
                              {t('returnables.received')}
                            </Button>
                            {k.heldQty > 0 && (
                              <>
                                <Button
                                  variant="secondary"
                                  onClick={() => setAsk({ what: 'returned', kind: k })}
                                >
                                  {t('returnables.give_back')}
                                </Button>
                                <Button variant="quiet" onClick={() => setAsk({ what: 'count', kind: k })}>
                                  {t('returnables.count')}
                                </Button>
                              </>
                            )}
                          </>
                        )}
                        {can('purchasing.suppliers') && (
                          <Button variant="quiet" onClick={() => setAsk({ what: 'kind', kind: k })}>
                            {t('returnables.edit')}
                          </Button>
                        )}
                      </span>
                    ),
                  },
                ]}
              />
              {claims.length > 0 && (
                <Card title={t('returnables.claims')}>
                  <ul className="grid gap-2">
                    {claims.map((c) => (
                      <li key={c.supplierId} className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          {c.supplierName} · <span className="num font-medium">{format.money(c.fils)}</span>
                        </span>
                        {can('purchasing.bills') && (
                          <Button variant="secondary" onClick={() => setAsk({ what: 'settle', claim: c })}>
                            {t('returnables.settle')}
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </div>
          )
        }
      </QueryView>
      {ask?.what === 'kind' && <KindForm kind={ask.kind} onClose={close} />}
      {(ask?.what === 'received' || ask?.what === 'returned' || ask?.what === 'count') && (
        <Move
          what={ask.what}
          kind={ask.kind}
          bills={(board.data?.billsToRecord ?? []).filter((b) => b.supplierId === ask.kind.supplierId)}
          onClose={close}
        />
      )}
      {ask?.what === 'settle' && <Settle claim={ask.claim} onClose={close} />}
    </>
  )
}

function useFailed() {
  const errorText = useErrorText('purchasing')
  const toast = useToast()
  return { onError: (e: unknown) => toast('error', errorText(e)) }
}

function KindForm({ kind, onClose }: { kind: Kind | null; onClose: () => void }) {
  const t = useT('purchasing')
  const failed = useFailed()
  const suppliers = useApi(purchasingApi.suppliers)
  const [id] = useState(() => kind?.id ?? newId())
  const [supplierId, setSupplierId] = useState(kind?.supplierId ?? '')
  const [name, setName] = useState(kind?.name ?? '')
  const [nameAr, setNameAr] = useState(kind?.nameAr ?? '')
  const [type, setType] = useState(kind?.kind ?? 'keg')
  const [deposit, setDeposit] = useState<number | null>(kind?.depositFils ?? null)
  const [days, setDays] = useState(kind?.returnDays ? String(kind.returnDays) : '')
  const save = useAction(purchasingApi.saveReturnable, { refreshes, onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={kind ? t('returnables.edit') : t('returnables.add')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!name.trim() || !supplierId}
          onClick={() =>
            save.mutate(
              {
                params: { id },
                body: {
                  supplierId,
                  name,
                  nameAr,
                  kind: type,
                  depositFils: deposit ?? 0,
                  returnDays: Number(days) || null,
                  status: 'active',
                },
              },
              failed,
            )
          }
        >
          {t('returnables.save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <SelectField
          label={t('returnables.supplier')}
          value={supplierId}
          disabled={kind !== null}
          onChange={(e) => setSupplierId(e.target.value)}
          options={[
            { value: '', label: t('returnables.choose') },
            ...(suppliers.data ?? []).map((s) => ({ value: s.id, label: s.name })),
          ]}
        />
        <TextField label={t('returnables.name')} value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label={t('returnables.name_ar')}
          value={nameAr}
          dir="rtl"
          onChange={(e) => setNameAr(e.target.value)}
        />
        <SelectField
          label={t('returnables.type')}
          value={type}
          onChange={(e) => setType(e.target.value as Kind['kind'])}
          options={CONTAINER_KINDS.map((k) => ({ value: k, label: t(`returnables.kind.${k}`) }))}
        />
        <MoneyField label={t('returnables.deposit')} value={deposit} onChange={setDeposit} />
        <TextField
          label={t('returnables.days')}
          value={days}
          dir="ltr"
          inputMode="numeric"
          onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))}
        />
      </div>
    </Dialog>
  )
}

function Move({
  what,
  kind,
  bills,
  onClose,
}: {
  what: 'received' | 'returned' | 'count'
  kind: Kind
  bills: Unrecorded[]
  onClose: () => void
}) {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const failed = useFailed()
  // One number for one dialog, so that a second tap changes nothing.
  const [moveId] = useState(newId)
  const [typed, setTyped] = useState('')
  const [billId, setBillId] = useState(bills[0]?.billId ?? '')
  const done = { refreshes, onDone: onClose }
  const receive = useAction(purchasingApi.receiveReturnables, done)
  const give = useAction(purchasingApi.returnReturnables, done)
  const count = useAction(purchasingApi.countReturnables, done)
  const number = Number(typed)
  const returnableId = kind.id
  const send = () => {
    if (what === 'received') {
      receive.mutate({ body: { moveId, returnableId, qty: number, billId: billId || null } }, failed)
    } else if (what === 'returned') give.mutate({ body: { moveId, returnableId, qty: number } }, failed)
    else count.mutate({ body: { moveId, returnableId, counted: number } }, failed)
  }
  return (
    <Dialog
      open
      size="sm"
      onClose={onClose}
      title={`${t(what === 'returned' ? 'returnables.give_back' : `returnables.${what}`)}: ${name(kind)}`}
      footer={
        <Button
          busy={receive.isPending || give.isPending || count.isPending}
          disabled={typed === '' || (what !== 'count' && number < 1)}
          onClick={send}
        >
          {t('returnables.save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <TextField
          label={t(what === 'count' ? 'returnables.counted' : 'returnables.how_many')}
          value={typed}
          dir="ltr"
          inputMode="numeric"
          autoFocus
          onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
        />
        {what === 'received' && (
          <SelectField
            label={t('returnables.bill')}
            value={billId}
            onChange={(e) => setBillId(e.target.value)}
            options={[
              ...bills.map((b) => ({
                value: b.billId,
                label: t('returnables.bill_line', {
                  number: b.number,
                  amount: format.money(b.depositFils - b.recordedFils),
                }),
              })),
              { value: '', label: t('returnables.no_bill') },
            ]}
          />
        )}
        {what === 'count' && <p className="text-sm text-ink-soft">{t('returnables.count_note')}</p>}
      </div>
    </Dialog>
  )
}

function Settle({ claim, onClose }: { claim: Claim; onClose: () => void }) {
  const t = useT('purchasing')
  const format = useFormat()
  const failed = useFailed()
  const [moveId] = useState(newId)
  const [fils, setFils] = useState<number | null>(claim.fils)
  const [how, setHow] = useState<'bill' | 'bank' | 'cash'>(claim.bills.length > 0 ? 'bill' : 'bank')
  const [billId, setBillId] = useState(claim.bills[0]?.id ?? '')
  const settle = useAction(purchasingApi.settleReturnables, { refreshes, onDone: onClose })
  return (
    <Dialog
      open
      size="sm"
      onClose={onClose}
      title={`${t('returnables.settle')}: ${claim.supplierName}`}
      footer={
        <Button
          busy={settle.isPending}
          disabled={!fils || (how === 'bill' && !billId)}
          onClick={() =>
            settle.mutate(
              {
                body: {
                  moveId,
                  supplierId: claim.supplierId,
                  fils: fils as number,
                  how,
                  billId: how === 'bill' ? billId : null,
                },
              },
              failed,
            )
          }
        >
          {t('returnables.save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <MoneyField label={t('returnables.amount')} value={fils} onChange={setFils} />
        <SelectField
          label={t('returnables.how')}
          value={how}
          onChange={(e) => setHow(e.target.value as 'bill' | 'bank' | 'cash')}
          options={(['bill', 'bank', 'cash'] as const)
            .filter((h) => h !== 'bill' || claim.bills.length > 0)
            .map((h) => ({ value: h, label: t(`returnables.how_${h}`) }))}
        />
        {how === 'bill' && (
          <SelectField
            label={t('returnables.bill')}
            value={billId}
            onChange={(e) => setBillId(e.target.value)}
            options={claim.bills.map((b) => ({
              value: b.id,
              label: t('returnables.bill_line', { number: b.number, amount: format.money(b.openFils) }),
            }))}
          />
        )}
      </div>
    </Dialog>
  )
}
