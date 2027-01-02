import { ALLERGENS, type Allergen } from '@mubinflow/contracts'
import { Chip } from '@/features/ordering/choice-chip'
import { useT } from '@/shared/i18n'

/** What somebody in the party must not eat. In red, because it is. */
export function AllergyChips({
  value,
  onChange,
  legend,
}: {
  value: readonly Allergen[]
  onChange: (next: Allergen[]) => void
  legend: string
}) {
  const t = useT('ordering')
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="mb-2 font-semibold">{legend}</legend>
      {ALLERGENS.map((a) => (
        <Chip
          key={a}
          tone="danger"
          on={value.includes(a)}
          onClick={() => onChange(value.includes(a) ? value.filter((x) => x !== a) : [...value, a])}
        >
          {t(`allergen.${a}`)}
        </Chip>
      ))}
    </fieldset>
  )
}
