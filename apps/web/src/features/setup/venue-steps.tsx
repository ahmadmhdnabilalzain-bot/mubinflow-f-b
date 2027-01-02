import { devicesApi, setupApi, type VenueType } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, LinkButton, useErrorText, useToast } from '@/shared/ui'

/** The pages of each kind of venue. The menu has them too; here they are the ones to set up first. */
const PACKS: { venues: VenueType[]; to: string; label: string }[] = [
  { venues: ['cafe'], to: '/cafe', label: 'extras.cafe' },
  { venues: ['bakery'], to: '/bakery', label: 'extras.bakery' },
  { venues: ['restaurant', 'hotel_outlet'], to: '/buffet', label: 'extras.buffet' },
  { venues: ['hotel_outlet', 'beach_club'], to: '/hotel', label: 'extras.hotel' },
  { venues: ['hotel_outlet', 'beach_club'], to: '/beach', label: 'extras.beach' },
  { venues: ['catering'], to: '/catering', label: 'extras.catering' },
  { venues: ['food_truck', 'catering'], to: '/popups', label: 'extras.popups' },
  { venues: ['canteen'], to: '/canteen', label: 'extras.canteen' },
  { venues: ['cloud_kitchen'], to: '/pos/packing', label: 'extras.packing' },
]

export function ExtrasStep({ onDone, done }: { onDone: () => void; done: boolean }) {
  const t = useT('setup')
  const { branch } = useSession()
  return (
    <div className="flex flex-wrap gap-2">
      {PACKS.filter((p) => p.venues.some((v) => branch.venueTypes.includes(v))).map((p) => (
        <LinkButton key={p.to} to={p.to} variant="secondary">
          {t(p.label)}
        </LinkButton>
      ))}
      {!done && <Button onClick={onDone}>{t('extras.done')}</Button>}
    </div>
  )
}

export function NightStep({ done, refresh }: { done: boolean; refresh: () => void }) {
  const t = useT('setup')
  const toast = useToast()
  const errorText = useErrorText('setup')
  const make = useAction(setupApi.makeDoorItems, { onDone: refresh })
  return (
    <div className="flex flex-wrap gap-2">
      {!done && (
        <Button
          busy={make.isPending}
          onClick={() => make.mutate({}, { onError: (e) => toast('error', errorText(e)) })}
        >
          {t('night.make')}
        </Button>
      )}
      <LinkButton to="/settings/nightlife" variant="secondary">
        {t('night.settings')}
      </LinkButton>
    </div>
  )
}

/** Screens to sell on, and the printers and terminals of the branch with a test for each. */
export function TillsStep() {
  const t = useT('setup')
  const toast = useToast()
  const errorText = useErrorText('setup')
  const { can } = useSession()
  const manage = can('devices.manage')
  const hardware = useApi(devicesApi.hardware, { enabled: manage, live: ['devices'] })
  const test = useAction(devicesApi.testPeripheral, { refreshes: [devicesApi.hardware] })
  return (
    <div className="grid gap-3">
      <ul className="grid gap-2">
        {hardware.data?.peripherals.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{p.name}</span>
            <Button
              variant="secondary"
              onClick={() =>
                test.mutate(
                  { params: { id: p.id } },
                  {
                    onSuccess: () => toast('done', t('tills.test_sent')),
                    onError: (e) => toast('error', errorText(e)),
                  },
                )
              }
            >
              {t('tills.test')}
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <LinkButton to="/settings/devices" variant="secondary">
          {t('tills.connect')}
        </LinkButton>
        {manage && (
          <LinkButton to="/settings/printers" variant="secondary">
            {t('tills.printers')}
          </LinkButton>
        )}
        <LinkButton to="/print/equipment" variant="secondary">
          {t('tills.equipment')}
        </LinkButton>
      </div>
    </div>
  )
}
