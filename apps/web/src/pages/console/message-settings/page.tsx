import { useState } from 'react'
import { useSession } from '@/entities/session'
import { PhoneAssistant } from '@/features/inbox/phone-assistant'
import { useT } from '@/shared/i18n'
import { PageHeader, Tabs } from '@/shared/ui'
import { Channels } from './channels.tsx'
import { DoNotCallList } from './do-not-call.tsx'
import { PhoneLines } from './phone-lines.tsx'
import { Replies } from './replies.tsx'
import { Wording } from './wording.tsx'

export default function MessageSettingsPage() {
  const t = useT('inbox')
  const { branch } = useSession()
  const [tab, setTab] = useState('channels')
  return (
    <>
      <PageHeader title={t('settings.title')} intro={t('settings.intro')} />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'channels', label: t('settings.tab.channels'), content: <Channels key={branch?.id} /> },
          {
            key: 'phone',
            label: t('settings.tab.phone'),
            content: (
              <>
                <PhoneLines key={branch?.id} />
                <PhoneAssistant key={`assistant-${branch?.id}`} />
              </>
            ),
          },
          { key: 'wording', label: t('settings.tab.wording'), content: <Wording /> },
          { key: 'replies', label: t('settings.tab.replies'), content: <Replies /> },
          { key: 'dnc', label: t('settings.tab.dnc'), content: <DoNotCallList /> },
        ]}
      />
    </>
  )
}
