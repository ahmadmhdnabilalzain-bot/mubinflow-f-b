import { type FeeStatement, taxApi } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { useState } from 'react'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  Stat,
  Table,
  TextField,
} from '@/shared/ui'

const lastMonth = (today: string) =>
  new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7)

export default function FeeStatementPage() {
  const t = useT('tax')
  const format = useFormat()
  const localName = useLocalName()
  const [month, setMonth] = useState(() => lastMonth(localDate(new Date())))
  const query = useApi(taxApi.feeStatement, { query: { month }, live: ['tax'], keepPrevious: true })
  type Day = FeeStatement['days'][number]
  const columns = [
    { header: t('invoices.date'), value: (d: Day) => d.day, kind: 'date' as const },
    { header: t('fees.bills'), value: (d: Day) => d.invoices, kind: 'number' as const },
    { header: t('fees.sales'), value: (d: Day) => d.salesFils, kind: 'money' as const },
    { header: t('doc.service_charge'), value: (d: Day) => d.serviceChargeFils, kind: 'money' as const },
    { header: t('doc.fee'), value: (d: Day) => d.feeFils, kind: 'money' as const },
  ]
  return (
    <>
      <PageHeader
        title={t('fees.title')}
        intro={t('fees.intro')}
        actions={
          <>
            <ExportButton fileName={`fee-${month}`} columns={columns} rows={query.data?.days ?? []} />
            <PrintButton />
          </>
        }
      />
      <div className="mb-4 sm:w-64" data-no-print>
        <TextField
          label={t('fees.month')}
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
        />
      </div>
      <QueryView query={query}>
        {(data) =>
          data.days.length === 0 ? (
            <EmptyState title={t('fees.empty')} body={t('fees.empty_body')} />
          ) : (
            <>
              <p className="mb-3 font-medium">
                {localName({ name: data.branchName, nameAr: data.branchNameAr })},{' '}
                {t(`common:emirate.${data.emirate}`)}, {format.month(data.month)}
              </p>
              {data.authority && (
                <p className="mb-3">{t('fees.paid_to', { authority: localName(data.authority) })}</p>
              )}
              {data.freeFood && (
                <p className="mb-3">
                  {data.freeFood.excessFils === null
                    ? t('fees.free_food_ask', { value: format.money(data.freeFood.valueFils) })
                    : t('fees.free_food', {
                        value: format.money(data.freeFood.valueFils),
                        excess: format.money(data.freeFood.excessFils),
                        fee: format.money(data.freeFood.feeFils ?? 0),
                      })}
                </p>
              )}
              <div className="mb-4 grid gap-3 sm:grid-cols-3">
                <Stat
                  label={t('fees.to_pay')}
                  value={format.money(data.totals.feeFils)}
                  {...(data.fileBy ? { note: t('fees.file_by', { date: format.date(data.fileBy) }) } : {})}
                />
                <Stat label={t('fees.sales')} value={format.money(data.totals.salesFils)} />
                <Stat label={t('fees.bills')} value={format.number(data.totals.invoices)} />
              </div>
              <Table
                caption={t('fees.title')}
                rows={data.days}
                rowKey={(d) => d.day}
                columns={[
                  { key: 'day', header: t('invoices.date'), cell: (d) => format.date(d.day) },
                  {
                    key: 'bills',
                    header: t('fees.bills'),
                    align: 'end',
                    optional: true,
                    cell: (d) => format.number(d.invoices),
                  },
                  {
                    key: 'sales',
                    header: t('fees.sales'),
                    align: 'end',
                    cell: (d) => format.amount(d.salesFils),
                  },
                  {
                    key: 'service',
                    header: t('doc.service_charge'),
                    align: 'end',
                    optional: true,
                    cell: (d) => format.amount(d.serviceChargeFils),
                  },
                  { key: 'fee', header: t('doc.fee'), align: 'end', cell: (d) => format.amount(d.feeFils) },
                ]}
              />
            </>
          )
        }
      </QueryView>
    </>
  )
}
