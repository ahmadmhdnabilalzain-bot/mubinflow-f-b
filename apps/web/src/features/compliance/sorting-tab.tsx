import { complianceApi, WASTE_FRACTIONS, type WasteFraction } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { dubaiToday } from '@/features/compliance/common'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Card,
  EmptyState,
  ExportButton,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextField,
  useErrorText,
} from '@/shared/ui'

/** Waste weighed by fraction, and the weight report for a period. */
export function SortingTab() {
  const t = useT('compliance')
  const format = useFormat()
  const errorText = useErrorText('compliance')
  const { can } = useSession()
  const [from, setFrom] = useState(() => `${dubaiToday().slice(0, 7)}-01`)
  const [to, setTo] = useState(() => dubaiToday())
  const report = useApi(complianceApi.sortedWaste, { query: { from, to }, live: ['compliance'] })
  const [onDate, setOnDate] = useState(() => dubaiToday())
  const [fraction, setFraction] = useState<WasteFraction>('food')
  const [kilos, setKilos] = useState('')
  const [collector, setCollector] = useState('')
  const [note, setNote] = useState('')
  const add = useAction(complianceApi.addSortedWaste, {
    refreshes: [complianceApi.sortedWaste],
    onDone: () => {
      setKilos('')
      setNote('')
    },
  })
  const qtyMilli = Math.round(Number(kilos.replace(',', '.')) * 1_000_000)
  const weight = (milli: number) => t('sorting.kg', { kg: milli / 1_000_000 })
  const name = (key: WasteFraction) => t(`sorting.fraction.${key}`)
  return (
    <div className="grid gap-4">
      {can('compliance.record') && (
        <Card title={t('sorting.add')}>
          <form
            className="grid gap-3 print:hidden sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault()
              add.mutate({ body: { weighedOn: onDate, fraction, qtyMilli, collector, note } })
            }}
          >
            <TextField
              type="date"
              label={t('sorting.date')}
              value={onDate}
              max={dubaiToday()}
              onChange={(e) => setOnDate(e.target.value)}
            />
            <SelectField
              label={t('sorting.fraction')}
              value={fraction}
              onChange={(e) => setFraction(e.target.value as WasteFraction)}
              options={WASTE_FRACTIONS.map((value) => ({ value, label: name(value) }))}
            />
            <TextField
              label={t('sorting.weight')}
              hint={t('sorting.weight_hint')}
              inputMode="decimal"
              dir="ltr"
              value={kilos}
              onChange={(e) => setKilos(e.target.value)}
            />
            <TextField
              label={t('sorting.collector')}
              value={collector}
              onChange={(e) => setCollector(e.target.value)}
            />
            <TextField label={t('sorting.note')} value={note} onChange={(e) => setNote(e.target.value)} />
            {add.error && (
              <p role="alert" className="text-danger">
                {errorText(add.error)}
              </p>
            )}
            <div className="sm:col-span-2">
              <Button
                type="submit"
                busy={add.isPending}
                disabled={!qtyMilli || (qtyMilli < 0 && !note.trim())}
              >
                {t('sorting.save')}
              </Button>
            </div>
          </form>
        </Card>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <TextField
          type="date"
          label={t('sorting.from')}
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField type="date" label={t('sorting.to')} value={to} onChange={(e) => setTo(e.target.value)} />
        <ExportButton
          fileName={t('sorting.tab')}
          rows={report.data?.entries ?? []}
          columns={[
            { header: t('sorting.date'), value: (e) => format.date(e.weighedOn) },
            { header: t('sorting.fraction'), value: (e) => name(e.fraction) },
            { header: t('sorting.weight'), value: (e) => e.qtyMilli / 1_000_000 },
            { header: t('sorting.collector'), value: (e) => e.collector },
            { header: t('sorting.note'), value: (e) => e.note },
          ]}
        />
        <PrintButton />
      </div>
      <QueryView query={report}>
        {(data) =>
          data.entries.length === 0 ? (
            <EmptyState title={t('sorting.empty')} body={t('sorting.empty_body')} />
          ) : (
            <>
              <Card title={t('sorting.totals')}>
                <dl className="grid gap-1">
                  {data.totals.map((row) => (
                    <div key={row.fraction} className="flex justify-between gap-3">
                      <dt>{name(row.fraction)}</dt>
                      <dd className="num">{weight(row.qtyMilli)}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
              <Table
                caption={t('sorting.tab')}
                rows={data.entries}
                rowKey={(e) => e.id}
                columns={[
                  { key: 'date', header: t('sorting.date'), cell: (e) => format.date(e.weighedOn) },
                  { key: 'fraction', header: t('sorting.fraction'), cell: (e) => name(e.fraction) },
                  { key: 'weight', header: t('sorting.weight'), cell: (e) => weight(e.qtyMilli) },
                  { key: 'who', header: t('records.person'), optional: true, cell: (e) => e.recordedByName },
                ]}
              />
            </>
          )
        }
      </QueryView>
    </div>
  )
}
