import type { ItemInput } from '@mubinflow/contracts'
import { countryWords } from '@mubinflow/core'
import { Controller, useFormContext, useWatch } from 'react-hook-form'
import { useI18n, useT } from '@/shared/i18n'
import { SelectField, TextField, Toggle } from '@/shared/ui'

/** Where most drinks on a UAE list come from. A dish already saying another keeps it. */
const COUNTRIES =
  'AE AR AT AU BE BR CH CL CN CZ DE DK ES FR GB GE GR HU IE IN IT JM JP KR LB MA MX NL NZ PE PH PL PT SE TH TR US ZA'.split(
    ' ',
  )

const numberOrNull = { setValueAs: (v: unknown) => (v === '' || v === null ? null : Number(v)) }
const textOrNull = { setValueAs: (v: string | null) => v?.trim() || null }

/** What menus say beside a dish: its number, how many it serves, from when, and the facts of a drink. */
export function DishFactsFields() {
  const t = useT('catalog')
  const { lang } = useI18n()
  const form = useFormContext<ItemInput>()
  const type = useWatch({ control: form.control, name: 'type' })
  const own = useWatch({ control: form.control, name: 'originCountry' })
  const drink = type === 'drink' || type === 'alcohol'
  const codes = own && !COUNTRIES.includes(own) ? [own, ...COUNTRIES] : COUNTRIES
  const number = (name: 'dishNumber' | 'serves' | 'proteinG', label: string, hint?: string, max?: number) => (
    <TextField
      label={label}
      hint={hint}
      type="number"
      min={name === 'proteinG' ? 0 : 1}
      max={max}
      dir="ltr"
      error={form.formState.errors[name]?.message}
      {...form.register(name, numberOrNull)}
    />
  )
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {number('dishNumber', t('facts.number'), t('facts.number_hint'), 9999)}
      {number('serves', t('facts.serves'), undefined, 100)}
      {number('proteinG', t('facts.protein'), undefined, 2000)}
      <TextField
        label={t('facts.new_until')}
        hint={t('facts.new_until_hint')}
        type="date"
        dir="ltr"
        {...form.register('newUntil', textOrNull)}
      />
      <TextField
        label={t('facts.served_from')}
        hint={t('facts.served_from_hint')}
        type="time"
        dir="ltr"
        {...form.register('servedFrom', textOrNull)}
      />
      <TextField
        label={t('facts.available_from')}
        type="date"
        dir="ltr"
        {...form.register('availableFrom', textOrNull)}
      />
      {drink && (
        <>
          <SelectField
            label={t('facts.country')}
            placeholder={t('facts.none')}
            options={codes.map((c) => ({ value: c, label: countryWords(c, lang) }))}
            {...form.register('originCountry', textOrNull)}
          />
          <Controller
            control={form.control}
            name="abvBp"
            render={({ field }) => (
              <TextField
                label={t('facts.abv')}
                type="number"
                min={0}
                max={100}
                step="0.1"
                dir="ltr"
                value={field.value == null ? '' : field.value / 100}
                onChange={(e) =>
                  field.onChange(e.target.value === '' ? null : Math.round(Number(e.target.value) * 100))
                }
              />
            )}
          />
          <TextField
            label={t('facts.style')}
            hint={t('facts.style_hint')}
            dir="ltr"
            {...form.register('drinkStyle', textOrNull)}
          />
          <TextField
            label={t('facts.style_ar')}
            dir="rtl"
            lang="ar"
            {...form.register('drinkStyleAr', textOrNull)}
          />
        </>
      )}
      {(['raw', 'noDiscounts'] as const).map((name) => (
        <Controller
          key={name}
          control={form.control}
          name={name}
          render={({ field }) => (
            <Toggle label={t(`facts.${name}`)} checked={field.value ?? false} onChange={field.onChange} />
          )}
        />
      ))}
    </div>
  )
}
