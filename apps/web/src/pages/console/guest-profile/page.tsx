import { guestsApi } from '@mubinflow/contracts'
import { Pencil } from 'lucide-react'
import { useState } from 'react'
import { useParams } from 'react-router'
import { useSession } from '@/entities/session'
import { GuestForm } from '@/features/guests/guest-form'
import { Needs } from '@/features/guests/parts'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Badge, Button, LinkButton, PageHeader, QueryView, Tabs } from '@/shared/ui'
import { AllergyDialog, StatusDialog } from './dialogs.tsx'
import { Loyalty } from './loyalty.tsx'
import { Overview } from './overview.tsx'
import { Privacy } from './privacy.tsx'

export default function GuestProfilePage() {
  const t = useT('guests')
  const { id = '' } = useParams()
  const { can } = useSession()
  const [tab, setTab] = useState('overview')
  const [dialog, setDialog] = useState<'edit' | 'allergies' | 'status' | null>(null)
  const profile = useApi(guestsApi.get, { params: { id }, live: ['guests'] })
  return (
    <QueryView query={profile}>
      {(guest) => (
        <>
          <PageHeader
            title={guest.name}
            intro={t('profile.number', { number: guest.regularNumber })}
            actions={
              <>
                {can('guests.edit') && (
                  <Button icon={<Pencil className="size-4" aria-hidden />} onClick={() => setDialog('edit')}>
                    {t('profile.edit')}
                  </Button>
                )}
                <LinkButton variant="secondary" to={`/print/guest-cards?guest=${guest.id}`}>
                  {t('card.print_own')}
                </LinkButton>
                {can('guests.health') && (
                  <Button variant="secondary" onClick={() => setDialog('allergies')}>
                    {t('profile.edit_allergies')}
                  </Button>
                )}
                {can('guests.block') && (
                  <Button variant="secondary" onClick={() => setDialog('status')}>
                    {t('status.title')}
                  </Button>
                )}
              </>
            }
          />
          <div className="mb-5 grid gap-2">
            <p className="flex flex-wrap items-center gap-2">
              {guest.phones.map((phone) => (
                <bdi key={phone} dir="ltr" className="num font-medium">
                  {phone}
                </bdi>
              ))}
              {guest.vip && <Badge tone="info">{t('badge.vip')}</Badge>}
              {guest.tags.map((tag) => (
                <Badge key={tag}>{tag}</Badge>
              ))}
            </p>
            <Needs allergies={guest.allergies ?? []} avoids={guest.avoids} />
            {guest.blockedReason && (
              <p className="font-medium text-danger">
                {t('profile.blocked', { reason: guest.blockedReason })}
              </p>
            )}
            {guest.slip && (
              <p>
                <Badge tone="warn">{t('badge.missing')}</Badge>{' '}
                {t('profile.missing', { usual: guest.slip.usualDays, days: guest.slip.daysSince })}
              </p>
            )}
          </div>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { key: 'overview', label: t('profile.tab.overview'), content: <Overview guest={guest} /> },
              { key: 'loyalty', label: t('profile.tab.loyalty'), content: <Loyalty guest={guest} /> },
              { key: 'privacy', label: t('profile.tab.privacy'), content: <Privacy guest={guest} /> },
            ]}
          />
          {dialog === 'edit' && <GuestForm guest={guest} onClose={() => setDialog(null)} />}
          {dialog === 'allergies' && <AllergyDialog guest={guest} onClose={() => setDialog(null)} />}
          {dialog === 'status' && <StatusDialog guest={guest} onClose={() => setDialog(null)} />}
        </>
      )}
    </QueryView>
  )
}
