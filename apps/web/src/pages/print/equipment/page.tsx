import { VenueType } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { equipmentFor } from '@/features/setup/equipment.ts'
import { useT } from '@/shared/i18n'
import { PrintButton, SelectField } from '@/shared/ui'

const POWER = ['first', 'on_it', 'size', 'not_on_it', 'restart'] as const
const INTERNET = ['sim', 'router', 'try_it'] as const
const BUYING = ['network', 'usb', 'serial', 'wireless', 'paper80', 'paper58'] as const
const BY_ITSELF = ['server', 'cloud_only', 'needs_internet', 'printing'] as const

/** What to buy, and what keeps selling when the power or the internet fails. To read on screen or keep on paper. */
export default function EquipmentPage() {
  const t = useT('equipment')
  const common = useT('common')
  const { branch } = useSession()
  const [chosen, setChosen] = useState<VenueType | ''>('')
  const types = chosen ? [chosen] : branch.venueTypes
  const list = (title: string, section: string, keys: readonly string[]) => (
    <section className="grid gap-2">
      <h2 className="text-lg font-semibold">{t(title)}</h2>
      <ul className="grid list-disc gap-1 ps-5">
        {keys.map((key) => (
          <li key={key}>{t(`${section}.${key}`)}</li>
        ))}
      </ul>
    </section>
  )
  return (
    <main className="mx-auto grid max-w-3xl gap-6 p-6 print:p-0">
      <header className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold">{t('title')}</h1>
          <span className="print:hidden">
            <PrintButton />
          </span>
        </div>
        <p className="rounded-card border-2 border-warn p-3 font-semibold">{t('untested')}</p>
      </header>
      {list('power.title', 'power', POWER)}
      {list('internet.title', 'internet', INTERNET)}
      {list('itself.title', 'itself', BY_ITSELF)}
      {list('buying.title', 'buying', BUYING)}
      <section className="grid gap-3">
        <h2 className="text-lg font-semibold">{t('hardware.title')}</h2>
        <SelectField
          className="max-w-xs print:hidden"
          label={t('hardware.for')}
          value={chosen}
          onChange={(e) => setChosen(e.target.value as VenueType | '')}
          options={[
            { value: '', label: t('hardware.mine') },
            ...VenueType.options.map((v) => ({ value: v, label: common(`venue.${v}`) })),
          ]}
        />
        <dl className="grid gap-3">
          {equipmentFor(types).map(({ device, need }) => (
            <div key={device} className="break-inside-avoid border-t border-line pt-2">
              <dt className="font-semibold">
                {t(`${device}.name`)} <span className="font-normal text-ink-soft">· {t(`need.${need}`)}</span>
              </dt>
              <dd>{t(`${device}.must`)}</dd>
            </div>
          ))}
        </dl>
        <p className="text-ink-soft">{t('no_models')}</p>
      </section>
    </main>
  )
}
