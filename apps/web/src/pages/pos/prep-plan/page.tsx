import { purchasingApi, type ThawPlan } from '@mubinflow/contracts'
import { Check } from 'lucide-react'
import { useState } from 'react'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { useQuantity } from '@/features/stock/quantity.ts'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import {
  Button,
  EmptyState,
  ExportButton,
  LinkButton,
  PrintButton,
  QueryView,
  ScreenBody,
  useErrorText,
  useToast,
} from '@/shared/ui'

type Line = ThawPlan['lines'][number]

/** What to take out of the freezer and what to make ahead. Ticked off as it is done. */
export default function PrepPlanPage() {
  const t = useT('purchasing')
  const format = useFormat()
  const quantity = useQuantity()
  const localName = useLocalName()
  const [when, setWhen] = useState<'today' | 'tomorrow'>('tomorrow')
  const plan = useApi(purchasingApi.prepPlan, { query: { when }, live: ['purchasing', 'stock'] })
  return (
    <div className="flex h-full flex-col">
      <PosHeader title={t('prep.title')}>
        {(['today', 'tomorrow'] as const).map((w) => (
          <Button
            key={w}
            size="lg"
            variant={when === w ? 'primary' : 'secondary'}
            aria-pressed={when === w}
            onClick={() => setWhen(w)}
          >
            {t(`prep.${w}`)}
          </Button>
        ))}
      </PosHeader>
      <ScreenBody className="p-3 sm:p-4">
        <QueryView query={plan}>
          {(data) => (
            <div className="grid gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <p className="flex-1 text-lg font-semibold">
                  {format.date(`${data.day}T12:00:00+04:00`)} ·{' '}
                  {t('prep.booked', { count: data.bookedGuests })}
                  {data.holiday && ` · ${localName(data.holiday)}`}
                  {data.ramadan && ` · ${t('prep.ramadan')}`}
                </p>
                <ExportButton
                  fileName={`thaw-and-prepare-${data.day}`}
                  rows={data.lines}
                  columns={[
                    { header: t('prep.task'), value: (l) => t(`prep.${l.task}`) },
                    { header: t('ingredient'), value: localName },
                    { header: t('prep.amount'), value: (l) => quantity(l.qty, l.baseUnit) },
                  ]}
                />
                <PrintButton />
              </div>
              {data.lines.length === 0 ? (
                <EmptyState
                  title={t('prep.none')}
                  body={t('prep.none_hint')}
                  action={<LinkButton to="/stock">{t('prep.to_stock')}</LinkButton>}
                />
              ) : (
                (['thaw', 'make'] as const).map((task) => (
                  <Section
                    key={task}
                    day={data.day}
                    task={task}
                    lines={data.lines.filter((l) => l.task === task)}
                  />
                ))
              )}
              <p className="text-ink-soft">{t('prep.how')}</p>
            </div>
          )}
        </QueryView>
      </ScreenBody>
    </div>
  )
}

function Section({ day, task, lines }: { day: string; task: Line['task']; lines: Line[] }) {
  const t = useT('purchasing')
  const localName = useLocalName()
  const quantity = useQuantity()
  const toast = useToast()
  const errorText = useErrorText('purchasing')
  const tick = useAction(purchasingApi.tickPrep, { refreshes: [purchasingApi.prepPlan] })
  if (lines.length === 0) return null
  return (
    <section aria-label={t(`prep.${task}`)} className="grid gap-2">
      <h2 className="text-2xl font-semibold">{t(`prep.${task}`)}</h2>
      <ul className="grid gap-2">
        {lines.map((line) => (
          <li
            key={line.ingredientId}
            aria-label={localName(line)}
            className={cx(
              'flex flex-wrap items-center gap-3 rounded-card border-2 bg-surface px-3 py-2',
              line.doneBy ? 'border-good' : 'border-line',
            )}
          >
            <p className="min-w-0 flex-1 text-2xl font-semibold">
              <bdi>{localName(line)}</bdi>
            </p>
            <p className="text-3xl font-bold num">
              <bdi>{quantity(line.qty, line.baseUnit)}</bdi>
            </p>
            <p className="w-full text-lg sm:order-last">
              {t('prep.need', {
                need: quantity(line.needQty, line.baseUnit),
                have: quantity(line.haveQty, line.baseUnit),
              })}
              {line.extraGuests > 0 && ` · ${t('prep.extra', { count: line.extraGuests })}`}
              {task === 'make' &&
                line.shelfLifeDays !== null &&
                ` · ${t('prep.keeps', { count: line.shelfLifeDays })}`}
              {line.short && <strong className="ms-2">{t('prep.short')}</strong>}
              {line.doneBy && ` · ${t('prep.done_by', { name: line.doneBy })}`}
            </p>
            <Button
              size="lg"
              variant={line.doneBy ? 'primary' : 'secondary'}
              aria-pressed={line.doneBy !== null}
              aria-label={t('prep.tick', { name: localName(line) })}
              icon={<Check className="size-6" aria-hidden />}
              onClick={() =>
                tick.mutate(
                  { params: { ingredientId: line.ingredientId }, body: { day, done: !line.doneBy } },
                  { onError: (error) => toast('error', errorText(error)) },
                )
              }
            >
              {t('prep.done')}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
