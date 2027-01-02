import { Armchair, Car, CloudFog, DoorOpen, Martini, Shirt } from 'lucide-react'
import type { ReactNode } from 'react'
import { NavLink } from 'react-router'
import { useSession } from '@/entities/session'
import { PosHeader } from '@/features/ordering/pos-header.tsx'
import { useT } from '@/shared/i18n'
import { cx } from '@/shared/lib/cx'

const tab = ({ isActive }: { isActive: boolean }) =>
  cx(
    'flex min-h-14 shrink-0 items-center gap-2 rounded-control px-4 font-medium',
    isActive ? 'bg-brand text-on-brand' : 'border border-line bg-surface hover:bg-sunken',
  )

/** The top of the screens of a night, with the places its staff move between. */
export function NightHeader({ title, children }: { title: string; children?: ReactNode }) {
  const t = useT('nightlife')
  const { can, branch } = useSession()
  const shisha = branch.shishaLicensed
  const places = [
    { to: '/pos/door', label: t('nav.door'), icon: DoorOpen, show: can('nightlife.door') },
    { to: '/pos/bar', label: t('nav.bar'), icon: Martini, show: can('ordering.take_orders') },
    { to: '/pos/vip', label: t('nav.vip'), icon: Armchair, show: can('nightlife.floor') },
    { to: '/pos/shisha', label: t('nav.shisha'), icon: CloudFog, show: shisha && can('nightlife.floor') },
    { to: '/pos/cloakroom', label: t('nav.cloakroom'), icon: Shirt, show: can('nightlife.floor') },
    { to: '/pos/valet', label: t('nav.valet'), icon: Car, show: can('nightlife.door') },
  ].filter((p) => p.show)
  return (
    <>
      <PosHeader title={title} compact till={false}>
        {children}
      </PosHeader>
      <nav
        aria-label={t('nav.screens')}
        className="flex gap-2 overflow-x-auto border-b border-line px-2 py-2"
      >
        {places.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} className={tab}>
            <Icon className="size-5" aria-hidden />
            {label}
          </NavLink>
        ))}
      </nav>
    </>
  )
}
