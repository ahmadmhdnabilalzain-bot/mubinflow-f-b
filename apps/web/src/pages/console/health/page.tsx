import { type Health, upkeepApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { call, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  LinkButton,
  PageHeader,
  QueryView,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { CheckList } from './check-list.tsx'
import { SupportAsks } from './support-asks.tsx'

export default function HealthPage() {
  const t = useT('upkeep')
  const health = useApi(upkeepApi.health, { live: ['sync'] })
  const [saving, setSaving] = useState(false)
  const toast = useToast()
  const errorText = useErrorText('upkeep')
  // Saved to this computer, so that the owner can read it before sending it to anybody.
  const saveBundle = async () => {
    setSaving(true)
    try {
      const bundle = await call(upkeepApi.supportBundle)
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' }),
      )
      const link = document.createElement('a')
      link.href = url
      link.download = `mubinflow-support-${bundle.madeAt.slice(0, 10)}.json`
      link.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      toast('error', errorText(error))
    } finally {
      setSaving(false)
    }
  }
  return (
    <>
      <PageHeader
        title={t('title')}
        intro={t('intro')}
        actions={
          <>
            <LinkButton variant="quiet" to="/print/computer-broke">
              {t('broke.open')}
            </LinkButton>
            <Button variant="quiet" busy={saving} onClick={() => void saveBundle()}>
              {t('bundle')}
            </Button>
            <Button variant="secondary" busy={health.isFetching} onClick={() => health.refetch()}>
              {t('again')}
            </Button>
          </>
        }
      />
      <SupportAsks />
      <QueryView query={health}>{(data) => <HealthView health={data} />}</QueryView>
    </>
  )
}

function HealthView({ health }: { health: Health }) {
  const t = useT('upkeep')
  const format = useFormat()
  const all = [...health.checks, ...health.venues.flatMap((v) => v.checks)]
  const problems = all.filter((c) => c.level === 'bad' || c.level === 'warn').length
  if (all.length === 0) return <EmptyState title={t('none.title')} body={t('none.body')} />
  return (
    <div className="grid gap-6">
      <p className="text-lg font-medium" role="status">
        {problems ? t('summary.look', { count: problems }) : t('summary.fine')}
      </p>
      {health.checks.length > 0 && (
        <Card title={t(health.isVenueServer ? 'here.venue' : 'here.server')}>
          <CheckList checks={health.checks} />
        </Card>
      )}
      {health.venues.map((venue) => (
        <Card
          key={venue.branchId}
          title={venue.name}
          actions={
            <Badge tone={venue.online ? 'good' : 'warn'}>{t(venue.online ? 'venue.on' : 'venue.away')}</Badge>
          }
        >
          {!venue.online && venue.lastSeenAt && (
            <p className="mb-3 text-sm text-ink-soft">
              {t('venue.last_seen', { when: format.dateTime(venue.lastSeenAt) })}
            </p>
          )}
          <CheckList checks={venue.checks} />
        </Card>
      ))}
      <Card title={t('outside.title')}>
        <p>{t(health.isVenueServer ? 'outside.venue' : 'outside.cloud')}</p>
      </Card>
    </div>
  )
}
