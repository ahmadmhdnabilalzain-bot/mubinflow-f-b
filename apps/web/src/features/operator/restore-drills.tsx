import { customersApi } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Card, Table } from '@/shared/ui'

/** The last good restore drill of this cloud and of each venue server. Nothing shows where none is reported. */
export function Drills() {
  const t = useT('operator')
  const format = useFormat()
  const query = useApi(customersApi.restoreDrills, { every: 60_000 })
  const data = query.data
  if (!data || (!data.cloud && data.venues.length === 0)) return null
  const state = (d: { lastGoodAt: string | null; failing: boolean }) => (
    <span className="flex flex-wrap items-center gap-2">
      {d.lastGoodAt ? t('drills.good', { when: format.dateTime(d.lastGoodAt) }) : t('drills.never')}
      {d.failing && <Badge tone="danger">{t('drills.failing')}</Badge>}
    </span>
  )
  return (
    <Card>
      <section aria-labelledby="drills" className="grid gap-3">
        <h2 id="drills" className="font-semibold">
          {t('drills.title')}
        </h2>
        {data.cloud && (
          <p className="flex flex-wrap gap-2">
            <span className="font-medium">{t('drills.cloud')}</span>
            {state(data.cloud)}
          </p>
        )}
        {data.venues.length > 0 && (
          <Table
            caption={t('drills.venues')}
            rows={data.venues}
            rowKey={(r) => `${r.companyName} ${r.branchName}`}
            columns={[
              { key: 'company', header: t('drills.company'), cell: (r) => r.companyName },
              { key: 'branch', header: t('drills.branch'), cell: (r) => r.branchName },
              { key: 'state', header: t('drills.last'), cell: state },
            ]}
          />
        )}
      </section>
    </Card>
  )
}
