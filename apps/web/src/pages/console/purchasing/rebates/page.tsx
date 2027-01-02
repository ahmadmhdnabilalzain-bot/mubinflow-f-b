import { purchasingApi, type Rebate } from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { parseMoney } from '@/features/purchasing/lines'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  TextField,
  useErrorText,
} from '@/shared/ui'

const refreshes = [purchasingApi.rebates]
const today = () => new Date(Date.now() + 4 * 3_600_000).toISOString().slice(0, 10)

export default function RebatesPage() {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const { can } = useSession()
  const rebates = useApi(purchasingApi.rebates, { live: ['purchasing'] })
  const end = useAction(purchasingApi.endRebate, { refreshes })
  const [adding, setAdding] = useState(false)
  const [recording, setRecording] = useState<Rebate | null>(null)
  const supplierOf = (r: Rebate) => name({ name: r.supplierName, nameAr: r.supplierNameAr })
  return (
    <>
      <PageHeader
        title={t('rebates.title')}
        intro={t('rebates.intro')}
        actions={
          <>
            <ExportButton
              fileName="rebates"
              rows={rebates.data ?? []}
              columns={[
                { header: t('suppliers.one'), value: supplierOf },
                { header: t('rebates.rate'), kind: 'number', value: (r) => r.rateBp / 100 },
                { header: t('rebates.purchases'), kind: 'money', value: (r) => r.purchasesFils },
                { header: t('rebates.earned'), kind: 'money', value: (r) => r.earnedFils },
                { header: t('rebates.received'), kind: 'money', value: (r) => r.receivedFils },
                { header: t('rebates.owed'), kind: 'money', value: (r) => r.owedFils },
              ]}
            />
            <PrintButton />
            {can('purchasing.suppliers') && (
              <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding(true)}>
                {t('rebates.add')}
              </Button>
            )}
          </>
        }
      />
      <QueryView query={rebates}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('rebates.empty')} body={t('rebates.empty_body')} />
          ) : (
            <div className="grid max-w-2xl gap-4">
              {list.map((r) => (
                <Card key={r.id} title={`${supplierOf(r)} · ${format.number(r.rateBp / 100)}%`}>
                  <p className="text-sm text-ink-soft">
                    {format.date(r.fromDate)} – {r.toDate ? format.date(r.toDate) : t('rebates.open_end')}
                  </p>
                  <dl className="my-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(
                      [
                        ['purchases', r.purchasesFils],
                        ['earned', r.earnedFils],
                        ['received', r.receivedFils],
                        ['owed', r.owedFils],
                      ] as const
                    ).map(([key, fils]) => (
                      <div key={key}>
                        <dt className="text-sm text-ink-soft">{t(`rebates.${key}`)}</dt>
                        <dd className="num font-semibold">{format.money(fils)}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="flex flex-wrap gap-2">
                    {can('purchasing.bills') && r.owedFils > 0 && (
                      <Button size="sm" onClick={() => setRecording(r)}>
                        {t('rebates.record')}
                      </Button>
                    )}
                    {can('purchasing.suppliers') && !r.toDate && r.fromDate <= today() && (
                      <Button
                        size="sm"
                        variant="quiet"
                        onClick={() => end.mutate({ params: { id: r.id }, body: { toDate: today() } })}
                      >
                        {t('rebates.end')}
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )
        }
      </QueryView>
      {adding && <Add onClose={() => setAdding(false)} />}
      {recording && <Record rebate={recording} onClose={() => setRecording(null)} />}
    </>
  )
}

function Add({ onClose }: { onClose: () => void }) {
  const t = useT('purchasing')
  const name = useLocalName()
  const errorText = useErrorText('purchasing')
  const suppliers = useApi(purchasingApi.suppliers)
  const [supplierId, setSupplier] = useState('')
  const [rate, setRate] = useState('')
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState('')
  const [minimum, setMinimum] = useState('')
  const save = useAction(purchasingApi.addRebate, { refreshes, onDone: onClose })
  const rateBp = Math.round(Number(rate.replace(',', '.')) * 100)
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('rebates.add')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!supplierId || !(rateBp > 0) || !from}
          onClick={() =>
            save.mutate({
              body: {
                supplierId,
                rateBp,
                fromDate: from,
                toDate: to || null,
                minPurchasesFils: parseMoney(minimum || '0') ?? 0,
              },
            })
          }
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <SelectField
          label={t('suppliers.one')}
          placeholder={t('choose')}
          value={supplierId}
          onChange={(e) => setSupplier(e.target.value)}
          options={(suppliers.data ?? []).map((s) => ({ value: s.id, label: name(s) }))}
        />
        <TextField
          label={t('rebates.rate')}
          inputMode="decimal"
          dir="ltr"
          value={rate}
          onChange={(e) => setRate(e.target.value)}
        />
        <TextField
          type="date"
          label={t('rebates.from')}
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField type="date" label={t('rebates.to')} value={to} onChange={(e) => setTo(e.target.value)} />
        <TextField
          label={t('rebates.minimum')}
          inputMode="decimal"
          dir="ltr"
          value={minimum}
          onChange={(e) => setMinimum(e.target.value)}
        />
      </div>
    </Dialog>
  )
}

function Record({ rebate, onClose }: { rebate: Rebate; onClose: () => void }) {
  const t = useT('purchasing')
  const errorText = useErrorText('purchasing')
  const [amount, setAmount] = useState((rebate.owedFils / 100).toFixed(2))
  const [vat, setVat] = useState('')
  const [how, setHow] = useState<'credit_note' | 'money'>('credit_note')
  const [reference, setReference] = useState('')
  const save = useAction(purchasingApi.receiveRebate, { refreshes, onDone: onClose })
  const netFils = parseMoney(amount)
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('rebates.record')}
      footer={
        <Button
          busy={save.isPending}
          disabled={!netFils}
          onClick={() =>
            save.mutate({
              params: { id: rebate.id },
              body: {
                date: today(),
                netFils: netFils ?? 0,
                vatFils: parseMoney(vat || '0') ?? 0,
                how,
                reference: reference || null,
              },
            })
          }
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <TextField
          label={t('rebates.amount')}
          inputMode="decimal"
          dir="ltr"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <TextField
          label={t('rebates.vat')}
          inputMode="decimal"
          dir="ltr"
          value={vat}
          onChange={(e) => setVat(e.target.value)}
        />
        <SelectField
          label={t('rebates.how')}
          value={how}
          onChange={(e) => setHow(e.target.value as 'credit_note' | 'money')}
          options={(['credit_note', 'money'] as const).map((v) => ({
            value: v,
            label: t(`rebates.how.${v}`),
          }))}
        />
        <TextField
          label={t('rebates.reference')}
          dir="ltr"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
      </div>
    </Dialog>
  )
}
