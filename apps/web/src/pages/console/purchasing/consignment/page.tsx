import { type ConsignmentRow, purchasingApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { BillForm, type BillStart, blankBillLine, vatOf } from '@/features/purchasing/bill-form'
import { QtyField, useUnits } from '@/features/stock/units'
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
  useErrorText,
  useToast,
} from '@/shared/ui'

/** A bill for what was used, ready to be checked against the supplier's paper. */
// A supplier without a tax number cannot charge VAT.
const billFor = (rows: readonly ConsignmentRow[], chargesVat: boolean): BillStart => ({
  supplierId: rows[0]?.supplierId ?? '',
  number: '',
  date: '',
  printed: { netFils: null, vatFils: null, totalFils: null },
  lines: rows
    .filter((r) => r.usedQty > 0)
    .map((r) => {
      const net = (r.owedFils / 100).toFixed(2)
      return {
        ...blankBillLine(),
        ingredientId: r.ingredientId,
        description: r.name,
        qty: r.usedQty,
        net,
        vat: chargesVat ? vatOf(net) : '0',
        vatTyped: !chargesVat,
        consigned: true,
      }
    }),
})

export default function ConsignmentPage() {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const { can } = useSession()
  const goods = useApi(purchasingApi.consignment, { live: ['purchasing', 'stock'] })
  const suppliers = useApi(purchasingApi.suppliers)
  const [billing, setBilling] = useState<ConsignmentRow[] | null>(null)
  const [returning, setReturning] = useState<ConsignmentRow | null>(null)
  const supplierOf = (r: ConsignmentRow) => name({ name: r.supplierName, nameAr: r.supplierNameAr })
  return (
    <>
      <PageHeader
        title={t('consignment.title')}
        intro={t('consignment.intro')}
        actions={
          <>
            <ExportButton
              fileName="consignment"
              rows={goods.data ?? []}
              columns={[
                { header: t('suppliers.one'), value: supplierOf },
                { header: t('ingredient'), value: name },
                { header: t('consignment.held'), value: (r) => format.qty(r.heldQty, r.baseUnit) },
                { header: t('consignment.used'), value: (r) => format.qty(r.usedQty, r.baseUnit) },
                { header: t('consignment.owed'), kind: 'money', value: (r) => r.owedFils },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <QueryView query={goods}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('consignment.empty')} body={t('consignment.empty_body')} />
          ) : (
            <div className="grid max-w-2xl gap-4">
              {[...Map.groupBy(rows, (r) => r.supplierId).values()].map((own) => (
                <Card
                  key={own[0]?.supplierId}
                  title={own[0] ? supplierOf(own[0]) : ''}
                  actions={
                    can('purchasing.bills') &&
                    own.some((r) => r.usedQty > 0) && (
                      <Button size="sm" onClick={() => setBilling(own)}>
                        {t('consignment.bill')}
                      </Button>
                    )
                  }
                >
                  <ul className="grid gap-3">
                    {own.map((r) => (
                      <li key={r.ingredientId} className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <span className="font-medium">{name(r)}</span>
                          <span className="block text-sm text-ink-soft">
                            {t('consignment.held')}: <bdi>{format.qty(r.heldQty, r.baseUnit)}</bdi>
                            {' · '}
                            {t('consignment.used')}: <bdi>{format.qty(r.usedQty, r.baseUnit)}</bdi>
                          </span>
                        </span>
                        <span className="flex items-center gap-2">
                          <span className="num font-medium">{format.money(r.owedFils)}</span>
                          {can('purchasing.receive') && r.heldQty > 0 && (
                            <Button size="sm" variant="quiet" onClick={() => setReturning(r)}>
                              {t('consignment.give_back')}
                            </Button>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Card>
              ))}
            </div>
          )
        }
      </QueryView>
      {billing && (
        <Dialog open kind="panel" title={t('consignment.bill')} onClose={() => setBilling(null)}>
          <BillForm
            initial={billFor(
              billing,
              Boolean(suppliers.data?.find((s) => s.id === billing[0]?.supplierId)?.trn),
            )}
            onSaved={() => setBilling(null)}
          />
        </Dialog>
      )}
      {returning && <GiveBack row={returning} onClose={() => setReturning(null)} />}
    </>
  )
}

function GiveBack({ row, onClose }: { row: ConsignmentRow; onClose: () => void }) {
  const t = useT('purchasing')
  const name = useLocalName()
  const units = useUnits()
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const [qty, setQty] = useState<number | null>(row.heldQty)
  const save = useAction(purchasingApi.returnConsigned, {
    refreshes: [purchasingApi.consignment],
    onDone: () => {
      toast('done', t('consignment.given_back'))
      onClose()
    },
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${t('consignment.give_back')}: ${name(row)}`}
      footer={
        <Button
          busy={save.isPending}
          disabled={!qty}
          onClick={() =>
            save.mutate({
              body: {
                supplierId: row.supplierId,
                lines: [{ ingredientId: row.ingredientId, qty: qty ?? 0 }],
              },
            })
          }
        >
          {t('consignment.give_back')}
        </Button>
      }
    >
      {save.error && (
        <p role="alert" className="text-danger">
          {errorText(save.error)}
        </p>
      )}
      <QtyField
        large
        label={t('consignment.give_back_qty')}
        value={qty}
        units={units({ baseUnit: row.baseUnit, packs: [], bottleQty: null })}
        onChange={setQty}
      />
    </Dialog>
  )
}
