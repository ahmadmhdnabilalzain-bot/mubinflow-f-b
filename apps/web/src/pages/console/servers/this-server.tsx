import type { CloudLink } from '@mubinflow/contracts'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Card, PageHeader } from '@/shared/ui'

/** What the page shows on the server in the venue itself. */
export function ThisServer({ link }: { link: CloudLink }) {
  const t = useT('sync')
  const format = useFormat()
  if (link.state === 'unlinked') return <PageHeader title={t('own.title')} intro={t('own.alone')} />
  return (
    <>
      <PageHeader title={t('own.title')} intro={t('own.intro')} />
      {link.forgotten && (
        <p role="alert" className="mb-4 rounded-card bg-warn-soft p-4 text-warn">
          {t('own.forgotten')}{' '}
          <Link to="/connect" className="font-medium underline underline-offset-4">
            {t('own.reconnect')}
          </Link>
        </p>
      )}
      <Card>
        <dl className="grid gap-4 sm:grid-cols-2">
          <Fact label={t('servers.state')}>
            {link.state === 'replaced' ? (
              <Badge>{t('state.cloud')}</Badge>
            ) : (
              <Badge tone={link.online ? 'good' : 'warn'}>
                {t(link.online ? 'state.online' : 'state.offline')}
              </Badge>
            )}
          </Fact>
          <Fact label={t('own.cloud')}>
            <bdi>{link.cloudUrl}</bdi>
          </Fact>
          <Fact label={t('own.last')}>
            {link.lastSeenAt ? format.dateTime(link.lastSeenAt) : t('own.none')}
          </Fact>
          <Fact label={t('own.unsent')}>{link.unsent ? format.number(link.unsent) : t('own.none')}</Fact>
        </dl>
      </Card>
    </>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-ink-soft">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  )
}
