import { Link } from 'react-router'
import { useSession } from '@/entities/session'
import { useLocalName, useT } from '@/shared/i18n'
import { PageHeader } from '@/shared/ui'

export default function HomePage() {
  const t = useT('identity')
  const localName = useLocalName()
  const { me, branch } = useSession()
  return (
    <>
      <PageHeader
        title={t('home.title', { name: me.user.name })}
        intro={t('home.intro', { company: me.company.name, branch: localName(branch) })}
      />
      {me.twoStep === 'suggested' && (
        <p role="note" className="max-w-xl rounded-card border border-line bg-surface p-4 text-ink-soft">
          {t('home.two_step')}{' '}
          <Link to="/account" className="font-semibold text-brand underline">
            {t('home.two_step_link')}
          </Link>
        </p>
      )}
    </>
  )
}
