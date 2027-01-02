import { orderingApi } from '@mubinflow/contracts'
import { GraduationCap } from 'lucide-react'
import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'

/** Whether the person at this screen is practising. */
export function usePractising(): boolean {
  const { can } = useSession()
  const status = useApi(orderingApi.practice, { live: ['ordering'], enabled: can('ordering.take_orders') })
  return status.data?.on === true
}

/** Stays across the top of every till screen while practising, so that nobody mistakes it for real work. */
export function PracticeBanner() {
  const t = useT('ordering')
  const { can } = useSession()
  const status = useApi(orderingApi.practice, { live: ['ordering'], enabled: can('ordering.take_orders') })
  if (status.data?.on !== true) return null
  const { drill } = status.data
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-center gap-2 bg-warn px-4 py-2 font-bold text-white dark:text-black"
    >
      <GraduationCap className="size-5 shrink-0" aria-hidden />
      <span>{drill ? t(`drill.${drill}.banner`) : t('practice.banner')}</span>
      <Link to="/pos/practice" className="inline-flex min-h-8 items-center underline">
        {t('practice.banner_end')}
      </Link>
    </div>
  )
}
