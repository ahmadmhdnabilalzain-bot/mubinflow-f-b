import { type Allergen, type GuestNeed, Language, Occasion, SeatingWish } from '@mubinflow/contracts'
import { useT } from '@/shared/i18n'
import { CheckboxField, SelectField, TextArea, TextField } from '@/shared/ui'
import { AllergyChips } from './allergy-chips.tsx'
import { NeedsChips } from './needs-fields.tsx'

export interface Details {
  notes: string
  allergies: Allergen[]
  allergyConsent: boolean
  occasion: Occasion | ''
  highChairs: string
  needs: GuestNeed[]
  seating: SeatingWish
  smoking: boolean
  language: 'en' | 'ar'
  marketingConsent: boolean
}
export const NO_DETAILS: Details = {
  notes: '',
  allergies: [],
  allergyConsent: false,
  occasion: '',
  highChairs: '',
  needs: [],
  seating: 'any',
  smoking: false,
  language: 'en',
  marketingConsent: false,
}
export const detailsBody = (d: Details) => ({
  ...d,
  notes: d.notes || null,
  occasion: d.occasion || null,
  highChairs: Number(d.highChairs || 0),
})

/** Wishes and notes, folded away so a phone booking stays quick. */
export function DetailsFields({ value, onChange }: { value: Details; onChange: (d: Details) => void }) {
  const t = useT('reservations')
  const set = (change: Partial<Details>) => onChange({ ...value, ...change })
  return (
    <>
      <AllergyChips
        legend={t('allergies')}
        value={value.allergies}
        onChange={(allergies) => set({ allergies })}
      />
      {value.allergies.length > 0 && (
        <CheckboxField
          label={t('allergy_keep')}
          checked={value.allergyConsent}
          onChange={(allergyConsent) => set({ allergyConsent })}
        />
      )}
      <details className="rounded-card border border-line">
        <summary className="min-h-14 cursor-pointer px-4 py-4 font-medium">{t('more')}</summary>
        <div className="grid gap-4 px-4 pb-4">
          <TextArea label={t('notes')} value={value.notes} onChange={(e) => set({ notes: e.target.value })} />
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label={t('occasion')}
              value={value.occasion}
              placeholder={t('occasion.none')}
              onChange={(e) => set({ occasion: Occasion.safeParse(e.target.value).data ?? '' })}
              options={Occasion.options.map((o) => ({ value: o, label: t(`occasion.${o}`) }))}
            />
            <TextField
              label={t('high_chairs')}
              inputMode="numeric"
              dir="ltr"
              value={value.highChairs}
              onChange={(e) => set({ highChairs: e.target.value.replace(/\D/g, '').slice(0, 1) })}
            />
            <SelectField
              label={t('seating')}
              value={value.seating}
              onChange={(e) => set({ seating: SeatingWish.parse(e.target.value) })}
              options={SeatingWish.options.map((o) => ({ value: o, label: t(`seating.${o}`) }))}
            />
            <SelectField
              label={t('guest_language')}
              value={value.language}
              onChange={(e) => set({ language: Language.parse(e.target.value) })}
              options={[
                { value: 'en', label: 'English' },
                { value: 'ar', label: 'العربية' },
              ]}
            />
          </div>
          <NeedsChips value={value.needs} onChange={(needs) => set({ needs })} />
          <CheckboxField
            label={t('smoking')}
            checked={value.smoking}
            onChange={(smoking) => set({ smoking })}
          />
          <CheckboxField
            label={t('consent')}
            checked={value.marketingConsent}
            onChange={(marketingConsent) => set({ marketingConsent })}
          />
        </div>
      </details>
    </>
  )
}
