import { Link } from 'react-router'
import { useT } from '@/shared/i18n'
import { Card, PageHeader, PrintButton } from '@/shared/ui'

/** What to do, in order, and where. Made to be printed and kept where the manager is. */
const CASES = [
  {
    key: 'till',
    steps: [
      { key: 'disconnect', to: '/settings/devices' },
      { key: 'pins', to: '/settings/people' },
      { key: 'connect', to: '/settings/devices' },
      { key: 'check', to: '/settings/activity' },
    ],
  },
  {
    key: 'key',
    steps: [
      { key: 'software', to: '/settings/integrations' },
      { key: 'partners', to: '/settings/bookings' },
      { key: 'suppliers', to: '/purchasing/suppliers' },
      { key: 'services', to: undefined },
      { key: 'check', to: '/settings/activity' },
    ],
  },
  {
    key: 'leaver',
    steps: [
      { key: 'block', to: '/settings/people' },
      { key: 'shared', to: '/settings/integrations' },
      { key: 'support', to: '/settings/subscription' },
      { key: 'server', to: '/settings/servers' },
      { key: 'check', to: '/settings/activity' },
    ],
  },
] as const

export default function EmergencyPage() {
  const t = useT('emergency')
  return (
    <>
      <PageHeader title={t('title')} intro={t('intro')} actions={<PrintButton />} />
      <div className="grid gap-5 lg:max-w-3xl">
        {CASES.map((found) => (
          <Card key={found.key} title={t(`${found.key}.title`)}>
            <ol className="grid list-decimal gap-3 ps-5">
              {found.steps.map((step) => (
                <li key={step.key}>
                  {t(`${found.key}.${step.key}`)}
                  {step.to && (
                    <>
                      {' '}
                      <Link className="whitespace-nowrap underline print:hidden" to={step.to}>
                        {t('open')}
                      </Link>
                    </>
                  )}
                </li>
              ))}
            </ol>
          </Card>
        ))}
      </div>
    </>
  )
}
