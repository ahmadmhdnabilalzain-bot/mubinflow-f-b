import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'

/** On every screen of a demo, so that nobody takes its figures for a real business. */
export function DemoBanner() {
  const t = useT('identity')
  const { me } = useSession()
  if (!me.company.demo) return null
  return (
    <div role="status" className="bg-warn-soft px-4 py-1 text-center text-sm font-medium text-warn">
      {t('demo.banner')}{' '}
      <Link to="/guide" className="underline underline-offset-4">
        {t('demo.tour')}
      </Link>
    </div>
  )
}
