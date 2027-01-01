import { useSession } from '@/entities/session'
import { useLocalName, useT } from '@/shared/i18n'
import { PageHeader } from '@/shared/ui'

export default function HomePage() {
  const t = useT('identity')
  const localName = useLocalName()
  const { me, branch } = useSession()
  return (
    <PageHeader
      title={t('home.title', { name: me.user.name })}
      intro={t('home.intro', { company: me.company.name, branch: localName(branch) })}
    />
  )
}
