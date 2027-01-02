import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { Dashboard } from '@/features/insights/dashboard'
import { useLocalName, useT } from '@/shared/i18n'
import { LinkButton, PageHeader } from '@/shared/ui'

export default function HomePage() {
  const t = useT('identity')
  const localName = useLocalName()
  const { me, branch, can } = useSession()
  return (
    <>
      <PageHeader
        title={t('home.title', { name: me.user.name })}
        // Somebody who sees the figures of several branches is not greeted with the name of one of them.
        intro={
          me.branches.length > 1 && me.permissions.includes('insights.view')
            ? localName({ name: me.company.name, nameAr: me.company.legalNameAr })
            : t('home.intro', {
                company: localName({ name: me.company.name, nameAr: me.company.legalNameAr }),
                branch: localName(branch),
              })
        }
      />
      {me.twoStep === 'suggested' && (
        <p
          role="note"
          className="mb-5 max-w-2xl rounded-card border border-line bg-surface p-4 text-ink-soft"
        >
          {t('home.two_step')}{' '}
          <Link to="/account" className="font-semibold text-brand underline">
            {t('home.two_step_link')}
          </Link>
        </p>
      )}
      {!me.company.setupCompletedAt && can('setup.manage') && (
        <div className="mb-5 flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-5">
          <p className="font-medium">{t('setup:home.card')}</p>
          <LinkButton to="/setup">{t('setup:home.open')}</LinkButton>
        </div>
      )}
      {can('insights.view') && <Dashboard />}
      <p className="mt-5">
        <Link to="/guide" className="font-semibold text-brand underline">
          {t('guides:nav')}
        </Link>
      </p>
    </>
  )
}
