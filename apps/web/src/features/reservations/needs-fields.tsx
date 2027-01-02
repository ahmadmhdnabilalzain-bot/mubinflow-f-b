import { GuestNeed } from '@mubinflow/contracts'
import { useT } from '@/shared/i18n'
import { ChipGroup } from '@/shared/ui'

/** What the party needs, tapped once. The prayer room is offered only where the venue has said where it is. */
export function NeedsChips({
  value,
  onChange,
  prayerRoom = true,
}: {
  value: GuestNeed[]
  onChange: (next: GuestNeed[]) => void
  prayerRoom?: boolean
}) {
  const t = useT('reservations')
  return (
    <ChipGroup
      label={t('needs.title')}
      options={GuestNeed.options
        .filter((n) => prayerRoom || n !== 'prayer_room' || value.includes(n))
        .map((n) => ({ value: n, label: t(`needs.${n}`) }))}
      value={value}
      onChange={(next) => onChange(next.flatMap((n) => GuestNeed.safeParse(n).data ?? []))}
    />
  )
}
