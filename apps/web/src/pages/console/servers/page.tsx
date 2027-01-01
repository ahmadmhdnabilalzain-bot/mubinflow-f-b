import { type Branch, syncApi, type VenueServer } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, PageHeader, QueryView, Table } from '@/shared/ui'
import { ClashedChanges } from './clashed-changes.tsx'
import { ConnectDialog } from './connect-dialog.tsx'
import { TakeBackDialog } from './take-back-dialog.tsx'
import { ThisServer } from './this-server.tsx'

/** A wrong clock puts wrong times on invoices. */
const CLOCK_TOLERANCE_MS = 2 * 60_000

interface Row {
  branch: Branch
  server: VenueServer | undefined
}

export default function ServersPage() {
  const link = useApi(syncApi.link, { live: ['sync'] })
  return (
    <QueryView query={link}>
      {(data) => (data.isVenueServer ? <ThisServer link={data} /> : <Servers />)}
    </QueryView>
  )
}

function Servers() {
  const t = useT('sync')
  const localName = useLocalName()
  const { me } = useSession()
  const servers = useApi(syncApi.listServers, { live: ['sync'] })
  const [connecting, setConnecting] = useState<Branch | null>(null)
  const [takingBack, setTakingBack] = useState<Row | null>(null)
  const close = useAction(syncApi.takeBack, { refreshes: [syncApi.listServers] })
  return (
    <>
      <PageHeader title={t('servers.title')} intro={t('servers.intro')} />
      <QueryView query={servers}>
        {(list) => (
          <Table<Row>
            caption={t('servers.title')}
            rows={me.branches.map((branch) => ({
              branch,
              server: list.find((s) => s.branchId === branch.id),
            }))}
            rowKey={(r) => r.branch.id}
            columns={[
              { key: 'branch', header: t('common:branch'), cell: (r) => localName(r.branch) },
              {
                key: 'runs',
                header: t('servers.runs_on'),
                cell: (r) => (r.server ? r.server.name : t('servers.cloud')),
              },
              { key: 'state', header: t('servers.state'), cell: (r) => <ServerState server={r.server} /> },
              {
                key: 'action',
                header: '',
                align: 'end',
                cell: (r) => {
                  if (!r.server) {
                    return (
                      <Button variant="secondary" size="sm" onClick={() => setConnecting(r.branch)}>
                        {t('servers.connect')}
                      </Button>
                    )
                  }
                  if (r.server.state === 'live') {
                    return (
                      <Button variant="quiet" size="sm" onClick={() => setTakingBack(r)}>
                        {t('servers.to_cloud')}
                      </Button>
                    )
                  }
                  return (
                    <Button
                      variant="quiet"
                      size="sm"
                      busy={close.isPending}
                      onClick={() => close.mutate({ params: { branchId: r.branch.id }, body: {} })}
                    >
                      {t('servers.stop')}
                    </Button>
                  )
                },
              },
            ]}
          />
        )}
      </QueryView>
      <ClashedChanges />
      {connecting && <ConnectDialog branch={connecting} onClose={() => setConnecting(null)} />}
      {takingBack?.server && (
        <TakeBackDialog
          branch={takingBack.branch}
          online={takingBack.server.online}
          onClose={() => setTakingBack(null)}
        />
      )}
    </>
  )
}

function ServerState({ server }: { server: VenueServer | undefined }) {
  const t = useT('sync')
  const format = useFormat()
  if (!server) return <Badge>{t('state.cloud')}</Badge>
  if (server.state === 'waiting') return <Badge tone="info">{t('state.waiting')}</Badge>
  if (server.state === 'copying') return <Badge tone="info">{t('state.copying')}</Badge>
  const skew = Math.round(Math.abs(server.clockSkewMs ?? 0) / 60_000)
  return (
    <div className="grid justify-items-start gap-1">
      {server.online ? (
        <Badge tone="good">{t('state.online')}</Badge>
      ) : (
        <Badge tone="warn">{t('state.offline')}</Badge>
      )}
      {!server.online && server.lastSeenAt && (
        <span className="text-sm text-ink-soft">
          {t('state.last_seen', { when: format.dateTime(server.lastSeenAt) })}
        </span>
      )}
      {Math.abs(server.clockSkewMs ?? 0) > CLOCK_TOLERANCE_MS && (
        <span className="text-sm text-warn">{t('state.clock', { count: skew })}</span>
      )}
      {server.waitingChanges > 0 && (
        <span className="text-sm text-warn">{t('state.stuck', { count: server.waitingChanges })}</span>
      )}
    </div>
  )
}
