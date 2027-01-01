import { EMIRATES, VENUE_TYPES } from '@mubinflow/contracts'
import { type Control, Controller, useWatch } from 'react-hook-form'
import { useT } from '@/shared/i18n'
import { ChipGroup, SelectField, Toggle } from '@/shared/ui'

/**
 * Emirate, kind of venue and licences: what decides which rules and screens apply.
 * Used inside the sign-up form (prefix "branch.") and the branch form (no prefix).
 */
export function BranchRuleFields({ control: outer, prefix }: { control: unknown; prefix: '' | 'branch.' }) {
  const t = useT('identity')
  // The two forms have different types but the same field names after the prefix.
  const control = outer as Control<Record<string, unknown>>
  const emirate = useWatch({ control, name: `${prefix}emirate` })
  return (
    <>
      <Controller
        control={control}
        name={`${prefix}emirate`}
        render={({ field, fieldState }) => (
          <SelectField
            {...field}
            value={String(field.value ?? '')}
            label={t('signup.emirate')}
            placeholder={t('signup.choose')}
            options={EMIRATES.map((e) => ({ value: e, label: t(`common:emirate.${e}`) }))}
            error={fieldState.error?.message}
          />
        )}
      />
      <Controller
        control={control}
        name={`${prefix}venueTypes`}
        render={({ field, fieldState }) => (
          <ChipGroup
            label={t('signup.venues')}
            value={(field.value as string[] | undefined) ?? []}
            onChange={field.onChange}
            options={VENUE_TYPES.map((v) => ({ value: v, label: t(`common:venue.${v}`) }))}
            error={fieldState.error?.message}
          />
        )}
      />
      {emirate !== 'SHJ' &&
        (['alcohol', 'shisha'] as const).map((kind) => (
          <Controller
            key={kind}
            control={control}
            name={`${prefix}${kind}Licensed`}
            render={({ field }) => (
              <Toggle
                label={t(kind)}
                hint={t(`${kind}_hint`)}
                checked={field.value === true}
                onChange={field.onChange}
              />
            )}
          />
        ))}
    </>
  )
}
