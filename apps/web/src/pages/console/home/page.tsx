import { useSession } from '@/entities/session'
import { Dashboard } from '@/features/insights/dashboard'
import { useLocalName, useT } from '@/shared/i18n'
import { PageHeader } from '@/shared/ui'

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
      {can('insights.view') && <Dashboard />}
    </>
  )
}
