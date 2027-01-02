import type { Permission } from '@mubinflow/contracts'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import { Button, Card, PageHeader, SelectField } from '@/shared/ui'
import { useGuideProgress } from './progress.ts'
import { GUIDE_ROLES, GUIDES, type GuideRole } from './steps.ts'

/** The guide that most likely fits what this person may do. They can pick another. */
function likelyRole(can: (permission: Permission) => boolean): GuideRole {
  if (can('identity.manage_company')) return 'owner'
  if (can('ledger.manage')) return 'accountant'
  if (can('people.plan_rota')) return 'manager'
  if (can('ordering.run_kitchen') && !can('payments.take')) return 'kitchen'
  return can('payments.shifts') ? 'cashier' : 'waiter'
}

/** The guest's side of the same venue, each in a new tab so that the guide stays where it is. */
function GuestPages() {
  const t = useT('guides')
  const { branch, can } = useSession()
  if (!can('reservations.view')) return null
  const pages = [
    { key: 'book', to: `/book/${branch.id}` },
    { key: 'gift', to: `/gift-card/${branch.id}` },
  ]
  return (
    <Card title={t('guest.title')}>
      <ul className="grid gap-2">
        {pages.map((page) => (
          <li key={page.key} className="flex flex-wrap items-center justify-between gap-2">
            <span>{t(`guest.${page.key}`)}</span>
            <a
              className="min-h-11 py-2 font-medium underline"
              href={page.to}
              target="_blank"
              rel="noreferrer"
            >
              {t('open')}
              <span className="sr-only"> {t(`guest.${page.key}`)}</span>
            </a>
          </li>
        ))}
      </ul>
    </Card>
  )
}

export function GuidePage() {
  const t = useT('guides')
  const navigate = useNavigate()
  const { can } = useSession()
  const [progress, setProgress] = useGuideProgress()
  const [role, setRole] = useState<GuideRole>(() => progress?.role ?? likelyRole(can))

  const show = (index: number) => {
    const step = GUIDES[role][index]
    if (!step) return
    setProgress({ role, step: index })
    navigate(`/${step.path}`)
  }

  return (
    <div className="grid gap-4 lg:max-w-2xl">
      <PageHeader title={t('title')} intro={t('intro')} />
      <GuestPages />
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-56">
          <SelectField
            label={t('role')}
            value={role}
            onChange={(e) => setRole(e.target.value as GuideRole)}
            options={GUIDE_ROLES.map((r) => ({ value: r, label: t(`role_${r}`) }))}
          />
        </div>
        <Button size="lg" onClick={() => show(0)}>
          {t('start')}
        </Button>
      </div>
      <ol className="grid gap-2">
        {GUIDES[role].map((step, i) => {
          const open = !step.permission || can(step.permission)
          return (
            <li
              key={step.key}
              className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-4"
            >
              <div className="min-w-56 flex-1">
                <h2 className="font-semibold">
                  {i + 1}. {t(`${role}.${step.key}.title`)}
                </h2>
                <p className="text-ink-soft">{t(`${role}.${step.key}.body`)}</p>
                {!open && <p className="text-sm text-warn">{t('no_access')}</p>}
              </div>
              {open && (
                <Button variant="secondary" size="lg" onClick={() => show(i)}>
                  {t('open')}
                </Button>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
