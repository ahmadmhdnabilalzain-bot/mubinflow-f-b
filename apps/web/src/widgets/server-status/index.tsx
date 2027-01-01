import { syncApi } from '@mubinflow/contracts'
import { CloudOff, History, MonitorX } from 'lucide-react'
import { type ReactNode, useSyncExternalStore } from 'react'
import { copyState, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'

/**
 * Says so when the records on the screen may not be the latest (in the cloud, while the venue is away), and that work
 * simply goes on (in the venue, without internet).
 */
export function ServerStatus() {
  const t = useT('sync')
  const copy = useSyncExternalStore(copyState.subscribe, copyState.get)
  const { data: link } = useApi(syncApi.link, { live: ['sync'] })
  if (copy) return <Strip icon={<History className="size-4 shrink-0" aria-hidden />}>{t('strip.copy')}</Strip>
  if (link?.state === 'replaced') {
    return <Strip icon={<MonitorX className="size-4 shrink-0" aria-hidden />}>{t('strip.replaced')}</Strip>
  }
  if (link?.state === 'live' && !link.online) {
    return <Strip icon={<CloudOff className="size-4 shrink-0" aria-hidden />}>{t('strip.no_internet')}</Strip>
  }
  return null
}

function Strip({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-warn-soft px-4 py-2 text-sm font-medium text-warn"
    >
      {icon}
      <span>{children}</span>
    </div>
  )
}
