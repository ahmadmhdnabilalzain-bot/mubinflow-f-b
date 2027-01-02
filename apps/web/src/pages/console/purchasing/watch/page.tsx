import { purchasingApi, type SupplierWatch } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
  useToast,
} from '@/shared/ui'

/** How each supplier has served, and the words to tell them what went wrong. */
export default function SupplierWatchPage() {
  const t = useT('purchasing')
  const name = useLocalName()
  const watch = useApi(purchasingApi.supplierWatch, { live: ['purchasing'] })
  return (
    <>
      <PageHeader
        title={t('watch.title')}
        intro={t('watch.intro')}
        actions={
          <>
            <ExportButton
              fileName="supplier-watch"
              rows={watch.data ?? []}
              columns={[
                { header: t('suppliers.name'), value: name },
                { header: t('watch.score'), kind: 'number', value: (s) => s.score },
                { header: t('watch.deliveries'), kind: 'number', value: (s) => s.deliveries },
                { header: t('watch.late'), kind: 'number', value: (s) => s.late },
                { header: t('watch.refused'), kind: 'number', value: (s) => s.refused },
              ]}
            />
            <PrintButton />
          </>
        }
      />
      <QueryView query={watch}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState title={t('watch.empty')} body={t('watch.empty_body')} />
          ) : (
            <ul className="grid gap-3 lg:grid-cols-2">
              {list.map((s) => (
                <li
                  key={s.supplierId}
                  aria-label={name(s)}
                  className="grid content-start gap-3 rounded-card border border-line bg-surface p-4"
                >
                  <Card supplier={s} />
                </li>
              ))}
            </ul>
          )
        }
      </QueryView>
    </>
  )
}

const percent = (bp: number) => Math.round(bp / 100)

function Card({ supplier: s }: { supplier: SupplierWatch }) {
  const t = useT('purchasing')
  const name = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const faults = [
    s.overdueOrders.length > 0 && t('watch.overdue', { orders: s.overdueOrders.join(', ') }),
    s.fillBp !== null && s.fillBp < 9_800 && t('watch.short', { percent: percent(s.fillBp) }),
    s.late > 0 && t('watch.were_late', { late: s.late, dated: s.dated }),
    s.refused > 0 && t('watch.had_refused', { count: s.refused }),
    (s.priceRiseBp ?? 0) >= 300 && t('watch.dearer', { percent: percent(s.priceRiseBp ?? 0) }),
  ].filter((line): line is string => typeof line === 'string')
  const message = [t('watch.hello', { supplier: name(s) }), '', ...faults, '', t('watch.thanks')].join('\n')
  const figure = (label: string, value: string) => (
    <div>
      <dt className="text-sm text-ink-soft">{label}</dt>
      <dd className="font-medium num">{value}</dd>
    </div>
  )
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{name(s)}</h2>
        {s.score === null ? (
          <Badge>{t('watch.none')}</Badge>
        ) : (
          <Badge tone={s.score >= 85 ? 'good' : s.score >= 65 ? 'info' : 'warn'}>
            {t('watch.score')} {format.number(s.score)}
          </Badge>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {figure(t('watch.deliveries'), format.number(s.deliveries))}
        {figure(t('watch.fill'), s.fillBp === null ? '–' : `${percent(s.fillBp)}%`)}
        {figure(t('watch.late'), t('watch.late_of', { late: s.late, dated: s.dated }))}
        {figure(t('watch.refused'), format.number(s.refused))}
        {figure(t('watch.price'), s.priceRiseBp === null ? '–' : `${percent(s.priceRiseBp)}%`)}
      </dl>
      {faults.length > 0 && (
        <details className="grid gap-2">
          <summary className="cursor-pointer font-medium">{t('watch.message')}</summary>
          <p className="mt-2 whitespace-pre-line rounded-card border border-line p-3">{message}</p>
          <Button
            variant="secondary"
            className="mt-2"
            onClick={() =>
              void navigator.clipboard.writeText(message).then(() => toast('done', t('watch.copied')))
            }
          >
            {t('watch.copy')}
          </Button>
        </details>
      )}
    </>
  )
}
