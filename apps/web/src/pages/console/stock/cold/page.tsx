import { type ColdUnit, type Place, stockApi } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** What a too warm fridge or freezer puts at risk, and the readings an inspector asks to see. */
export default function ColdPage() {
  const t = useT('stock')
  // Refreshed when a new reading comes in, and when somebody says which place a unit is.
  const report = useApi(stockApi.cold, { live: ['stock', 'compliance.checks'], every: 60_000 })
  return (
    <>
      <PageHeader title={t('cold.title')} intro={t('cold.intro')} actions={<PrintButton />} />
      <QueryView query={report}>
        {({ units, places }) =>
          units.length === 0 ? (
            <EmptyState title={t('cold.empty')} body={t('cold.empty_body')} />
          ) : (
            <div className="grid gap-8">
              {units.map((unit) => (
                <Unit key={unit.equipmentId} unit={unit} places={places} />
              ))}
            </div>
          )
        }
      </QueryView>
    </>
  )
}

function Unit({ unit, places }: { unit: ColdUnit; places: Place[] }) {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const { can } = useSession()
  const toast = useToast()
  const errorText = useErrorText('stock')
  const save = useAction(stockApi.setUnitPlace, { refreshes: [stockApi.cold] })
  const degrees = (tenths: number) => t('cold.degrees', { value: format.number(tenths / 10) })
  const when = (at: string) => format.dateTime(at)
  return (
    <section aria-labelledby={`unit-${unit.equipmentId}`} className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={`unit-${unit.equipmentId}`} className="text-xl font-semibold">
          {unit.name}
        </h2>
        <Badge tone="danger">{degrees(unit.tempTenthC)}</Badge>
        {unit.valueFils !== null && (
          <p className="ms-auto text-xl font-semibold num">
            {t('cold.worth', { amount: format.money(unit.valueFils) })}
          </p>
        )}
      </div>
      <ul className="grid gap-1 rounded-card bg-danger-soft p-3 font-medium text-danger">
        <li>{t('cold.warm_since', { when: when(unit.warmSince) })}</li>
        <li>
          {unit.lastGoodAt ? t('cold.last_good', { when: when(unit.lastGoodAt) }) : t('cold.never_good')}
        </li>
        <li className="font-semibold">
          {unit.throwOutAt ? t('cold.throw_out', { when: when(unit.throwOutAt) }) : t('cold.check_food')}
        </li>
      </ul>
      {can('stock.manage') && (
        <div className="max-w-sm print:hidden">
          <SelectField
            label={t('cold.place')}
            hint={t('cold.place_hint')}
            value={unit.placeId ?? ''}
            disabled={save.isPending}
            onChange={(e) =>
              save.mutate(
                { params: { id: unit.equipmentId }, body: { placeId: e.target.value || null } },
                { onError: (error) => toast('error', errorText(error)) },
              )
            }
            options={[
              { value: '', label: t('cold.place_unknown') },
              ...places.map((p) => ({ value: p.id, label: name(p) })),
            ]}
          />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{t('cold.move_first')}</h3>
        <span className="print:hidden">
          <ExportButton
            fileName="at-risk"
            rows={unit.items}
            columns={[
              { header: t('ingredient.name'), value: name },
              { header: t('ingredient.unit'), value: (r) => t(`base.${r.baseUnit}`) },
              { header: t('cold.qty'), kind: 'number', value: (r) => r.qty / 1_000 },
              ...(unit.valueFils === null
                ? []
                : [{ header: t('cold.value'), kind: 'money' as const, value: (r: Item) => r.valueFils }]),
              { header: t('cold.expires'), value: (r) => r.expiresOn },
            ]}
          />
        </span>
      </div>
      {unit.items.length === 0 ? (
        <p className="text-ink-soft">{t('cold.nothing_inside')}</p>
      ) : (
        <Table
          caption={t('cold.inside', { unit: unit.name })}
          rows={unit.items}
          rowKey={(r) => r.ingredientId}
          columns={[
            {
              key: 'name',
              header: t('ingredient.name'),
              cell: (r) => (
                <span className="flex flex-wrap items-center gap-2">
                  {name(r)}
                  {r.expired && <Badge tone="danger">{t('cold.expired')}</Badge>}
                </span>
              ),
            },
            {
              key: 'qty',
              header: t('cold.qty'),
              align: 'end',
              cell: (r) => <bdi>{format.qty(r.qty, r.baseUnit)}</bdi>,
            },
            ...(unit.valueFils === null
              ? []
              : [
                  {
                    key: 'value',
                    header: t('cold.value'),
                    align: 'end' as const,
                    cell: (r: Item) => (r.valueFils === null ? '—' : format.money(r.valueFils)),
                  },
                ]),
            {
              key: 'expires',
              header: t('cold.expires'),
              optional: true,
              cell: (r) => (r.expiresOn ? format.date(r.expiresOn) : '—'),
            },
          ]}
        />
      )}
      <h3 className="font-semibold">{t('cold.readings')}</h3>
      <ol className="grid gap-1">
        {unit.readings.map((r) => (
          <li key={r.at} className="flex flex-wrap gap-x-3 border-b border-line py-1">
            <span className="num">{when(r.at)}</span>
            <span className={r.ok ? 'num' : 'font-semibold text-danger num'}>{degrees(r.tempTenthC)}</span>
            <span>{r.byName}</span>
            {r.correctiveAction && <span className="text-ink-soft">{r.correctiveAction}</span>}
          </li>
        ))}
      </ol>
    </section>
  )
}

type Item = ColdUnit['items'][number]
