import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import { TextField } from '@/shared/ui'

/** At a café's counter: the name to call out and to write on the cup. Nothing shows in other venues. */
export function CupName({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useT('segments')
  const { branch } = useSession()
  if (!branch.venueTypes.includes('cafe')) return null
  return (
    <TextField
      label={t('cafe.name_for_cup')}
      hideLabel
      placeholder={t('cafe.name_for_cup')}
      className="[&_input]:h-14 [&_input]:text-lg"
      autoComplete="off"
      maxLength={40}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}
