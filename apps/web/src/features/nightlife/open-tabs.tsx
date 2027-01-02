import { nightlifeApi, type TillOpenTab } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { LinkButton } from '@/shared/ui'

/** Tabs nobody has settled yet, for whoever is about to close a drawer. */
export function useOpenTabs() {
  return useApi(nightlifeApi.tillOpenTabs, { live: ['nightlife', 'ordering'] }).data ?? []
}

export function OpenTabs({ tabs }: { tabs: TillOpenTab[] }) {
  const t = useT('nightlife')
  const format = useFormat()
  if (tabs.length === 0) return null
  return (
    <div className="grid gap-2 rounded-card border border-line bg-warn-soft p-4" role="alert">
      <h2 className="font-semibold">
        {t('left_open.title', {
          count: tabs.length,
          amount: format.money(tabs.reduce((s, x) => s + x.openFils, 0)),
        })}
      </h2>
      <ul className="grid gap-1 text-sm">
        {tabs.map((tab) => (
          <li key={tab.id}>
            <bdi className="font-medium">{tab.name}</bdi> ·{' '}
            <span className="num">{format.money(tab.openFils)}</span>
            {tab.holdFils > 0 && (
              <>
                {' · '}
                {t('left_open.held', { amount: format.money(tab.holdFils), codes: tab.codes.join(', ') })}
              </>
            )}
            {tab.lastNight && (
              <span className="font-semibold text-danger"> · {t('left_open.last_night')}</span>
            )}
            {tab.keptReason && <span className="text-ink-soft"> · {tab.keptReason}</span>}
          </li>
        ))}
      </ul>
      <LinkButton size="lg" variant="secondary" to="/pos/bar">
        {t('left_open.open_bar')}
      </LinkButton>
    </div>
  )
}
