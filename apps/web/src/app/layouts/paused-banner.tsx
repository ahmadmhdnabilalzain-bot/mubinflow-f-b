import { PauseCircle } from 'lucide-react'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'

/** Said on every selling screen, before anybody tries to sell. */
export function PausedBanner() {
  const t = useT('common')
  const { branch } = useSession()
  if (branch.status === 'active') return null
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-warn-soft px-4 py-2 font-semibold text-warn"
    >
      <PauseCircle className="size-5" aria-hidden />
      {t('branch_paused')}
    </div>
  )
}
