import { WifiOff } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { connectionState } from '@/shared/api'
import { useT } from '@/shared/i18n'

export function ConnectionBanner() {
  const t = useT('common')
  const online = useSyncExternalStore(connectionState.subscribe, connectionState.get)
  if (online) return null
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-warn-soft px-4 py-2 text-sm font-medium text-warn"
    >
      <WifiOff className="size-4" aria-hidden />
      {t('offline')}
    </div>
  )
}
