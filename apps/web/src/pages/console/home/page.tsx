import { useSession } from '@/entities/session'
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
        intro={t('home.intro', { company: me.company.name, branch: localName(branch) })}
      />
      {!me.company.setupCompletedAt && can('setup.manage') && (
        <div className="flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface p-5">
          <p className="font-medium">{t('setup:home.card')}</p>
          <LinkButton to="/setup">{t('setup:home.open')}</LinkButton>
        </div>
      )}
    </>
  )
}
