import { type AlertKind, type AlertRule, insightsApi } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { useState } from 'react'
import { useVenueLink } from '@/entities/server'
import { CameraSettingsCard } from '@/features/cameras/camera-settings'
import { Schedules } from '@/features/insights/schedules'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import {
  Button,
  MoneyField,
  PageHeader,
  QueryView,
  SelectField,
  TextField,
  Toggle,
  useToast,
} from '@/shared/ui'

/** How each rule's figure is typed in: money, a number of prints or minutes, or a percentage. */
const FIGURE: Partial<Record<AlertKind, 'money' | 'number' | 'percent'>> = {
  high_voids: 'money',
  reprints: 'number',
  discount_cluster: 'number',
  guest_cluster: 'number',
  cash_short: 'money',
  late_orders: 'number',
  price_rise: 'percent',
  device_offline: 'number',
  server_offline: 'number',
}

export default function AlertsPage() {
  const t = useT('insights')
  const query = useApi(insightsApi.alertSettings)
  // Scheduled reports are made and sent in the cloud.
  const venue = useVenueLink()
  return (
    <>
      <PageHeader title={t('alerts.title')} intro={t('alerts.intro')} />
      <QueryView query={query}>
        {(data) => (
          <ul className="grid gap-3 lg:max-w-3xl">
            {data.rules.map((rule) => (
              <Rule key={`${rule.kind}-${JSON.stringify(rule)}`} rule={rule} people={data.people} />
            ))}
          </ul>
        )}
      </QueryView>
      {venue ? null : <Schedules />}
      <CameraSettingsCard />
      <Rebuild />
    </>
  )
}

/** For sales made before the reports existed, or after a repair: the figures are worked out from the documents again. */
function Rebuild() {
  const t = useT('insights')
  const toast = useToast()
  const today = localDate(new Date())
  const [range, setRange] = useState({ from: addDays(today, -30), to: today })
  const run = useAction(insightsApi.rebuild, {
    refreshes: [insightsApi.home, insightsApi.report],
    onDone: ({ documents }) => toast('done', t('rebuild.done', { count: documents })),
  })
  return (
    <section className="mt-8 rounded-card border border-line bg-surface p-4 lg:max-w-3xl">
      <h2 className="font-semibold">{t('rebuild.title')}</h2>
      <p className="mt-1 text-sm text-ink-soft">{t('rebuild.intro')}</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        {(['from', 'to'] as const).map((key) => (
          <TextField
            key={key}
            type="date"
            label={t(`filter.${key}`)}
            value={range[key]}
            onChange={(e) => e.target.value && setRange({ ...range, [key]: e.target.value })}
          />
        ))}
        <Button variant="secondary" busy={run.isPending} onClick={() => run.mutate({ body: range })}>
          {t('rebuild.run')}
        </Button>
      </div>
    </section>
  )
}

function Rule({
  rule,
  people,
}: {
  rule: AlertRule
  people: { id: string; name: string; nameAr: string | null }[]
}) {
  const t = useT('insights')
  const toast = useToast()
  const localName = useLocalName()
  const [draft, setDraft] = useState(rule)
  const save = useAction(insightsApi.saveAlertRule, {
    refreshes: [insightsApi.alertSettings],
    onDone: () => toast('done', t('alerts.saved')),
  })
  const figure = FIGURE[rule.kind]
  const changed = JSON.stringify(draft) !== JSON.stringify(rule)
  return (
    <li className="rounded-card border border-line bg-surface p-4" data-testid={`rule-${rule.kind}`}>
      <Toggle
        label={t(`alerts.${rule.kind}`)}
        hint={t(`alerts.${rule.kind}_hint`)}
        checked={draft.enabled}
        onChange={(enabled) => setDraft({ ...draft, enabled })}
      />
      {draft.enabled && (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          {figure === 'money' && (
            <div className="w-48">
              <MoneyField
                label={t(`alerts.${rule.kind}_figure`)}
                value={draft.threshold}
                onChange={(threshold) => setDraft({ ...draft, threshold })}
              />
            </div>
          )}
          {(figure === 'number' || figure === 'percent') && (
            <div className="w-48">
              <TextField
                label={t(`alerts.${rule.kind}_figure`)}
                inputMode="numeric"
                dir="ltr"
                value={
                  draft.threshold === null
                    ? ''
                    : String(figure === 'percent' ? draft.threshold / 100 : draft.threshold)
                }
                onChange={(e) => {
                  const n = Number(e.target.value)
                  if (/^\d*$/.test(e.target.value)) {
                    setDraft({
                      ...draft,
                      threshold: e.target.value === '' ? null : figure === 'percent' ? n * 100 : n,
                    })
                  }
                }}
              />
            </div>
          )}
          <div className="w-60">
            <SelectField
              label={t('alerts.who')}
              value={draft.userId ?? ''}
              onChange={(e) => setDraft({ ...draft, userId: e.target.value || null })}
              options={[
                { value: '', label: t('alerts.everyone') },
                ...people.map((p) => ({ value: p.id, label: localName(p) })),
              ]}
            />
          </div>
        </div>
      )}
      {changed && (
        <div className="mt-3">
          <Button
            busy={save.isPending}
            onClick={() =>
              save.mutate({
                params: { kind: rule.kind },
                body: { enabled: draft.enabled, threshold: draft.threshold, userId: draft.userId },
              })
            }
          >
            {t('alerts.save')}
          </Button>
        </div>
      )}
    </li>
  )
}
