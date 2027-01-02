import { type MyRule, type RuleArea, subscriptionApi } from '@mubinflow/contracts'
import { Link } from 'react-router'
import { useVenueLink } from '@/entities/server'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  PrintButton,
  QueryView,
  useErrorText,
  useToast,
} from '@/shared/ui'

/** Where each area of a rule is set or kept. */
const SCREENS: Record<RuleArea, string> = {
  charges: '/settings/charges',
  tax: '/money/vat',
  invoices: '/money/invoices',
  alcohol: '/compliance/alcohol',
  food_safety: '/compliance/safety',
  licences: '/compliance/licences',
  staff: '/team/staff',
  payroll: '/team/payroll',
  privacy: '/settings/privacy',
  bookings: '/settings/bookings',
}

export default function RulesPage() {
  const t = useT('operator')
  const venue = useVenueLink()
  return (
    <>
      <PageHeader title={t('rules.title')} intro={t('rules.intro')} actions={<PrintButton />} />
      {venue ? <p className="text-ink-soft">{t('rules.in_cloud')}</p> : <List />}
    </>
  )
}

function List() {
  const t = useT('operator')
  const query = useApi(subscriptionApi.rulesForMe, { live: ['operator'] })
  return (
    <QueryView query={query}>
      {(rules) =>
        rules.length === 0 ? (
          <EmptyState title={t('rules.none')} body={t('rules.none_hint')} />
        ) : (
          <div className="grid gap-4 lg:max-w-3xl">
            {rules.map((rule) => (
              <Rule key={rule.id} rule={rule} />
            ))}
          </div>
        )
      }
    </QueryView>
  )
}

function Rule({ rule }: { rule: MyRule }) {
  const t = useT('operator')
  const { lang } = useI18n()
  const local = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('operator')
  const confirm = useAction(subscriptionApi.confirmRule, { refreshes: [subscriptionApi.rulesForMe] })
  const title = lang === 'ar' ? rule.titleAr : rule.titleEn
  return (
    <Card>
      <section aria-label={title} className="grid gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p>
          <Badge tone="warn">{t('rules.from', { date: format.date(rule.startsOn) })}</Badge>
        </p>
        <p className="whitespace-pre-line">{lang === 'ar' ? rule.bodyAr : rule.bodyEn}</p>
        <p className="text-sm">
          <a className="underline" href={rule.sourceUrl} target="_blank" rel="noopener noreferrer">
            {t('rules.source', { date: format.date(rule.sourceDate) })}
          </a>
        </p>
        {rule.areas.length > 0 && (
          <div className="grid gap-1">
            <h3 className="font-semibold">{t('rules.look_at')}</h3>
            <ul className="flex flex-wrap gap-3">
              {rule.areas.map((area) => (
                <li key={area}>
                  <Link className="font-medium underline" to={SCREENS[area]}>
                    {t(`rules.area.${area}`)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        <ul className="grid gap-2">
          {rule.branches.map((b) => (
            <li key={b.branchId} className="flex flex-wrap items-center justify-between gap-2">
              <bdi className="font-medium">{local(b)}</bdi>
              {b.readAt ? (
                <span className="text-sm text-ink-soft">
                  {t('rules.read_by', { name: b.readBy ?? '', date: format.date(b.readAt.slice(0, 10)) })}
                </span>
              ) : (
                <Button
                  busy={confirm.isPending}
                  onClick={() =>
                    confirm.mutate(
                      { params: { id: rule.id }, body: { branchId: b.branchId } },
                      { onError: (e) => toast('error', errorText(e)) },
                    )
                  }
                >
                  {t('rules.confirm')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </Card>
  )
}
