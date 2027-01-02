import { identityApi, type LegalEntity } from '@mubinflow/contracts'
import { useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { SelectField } from '@/shared/ui'

/** The companies the business sells through. Screens name them only where there is more than one. */
export function useLegalEntities() {
  const { lang } = useI18n()
  const data = useApi(identityApi.legalEntities, { live: ['identity'] }).data
  const entities = data?.entities ?? []
  const nameOf = (entity: Pick<LegalEntity, 'name' | 'nameAr'>) =>
    (lang === 'ar' && entity.nameAr) || entity.name
  /** The one a branch belongs to on a day: yyyy-mm-dd. */
  const entityOf = (branchId: string, day: string) => {
    const move = (data?.moves ?? []).filter((m) => m.branchId === branchId && m.from <= day).at(-1)
    return entities.find((e) => e.id === move?.entityId) ?? entities[0]
  }
  const planned = (branchId: string, day: string) =>
    (data?.moves ?? []).find((m) => m.branchId === branchId && m.from > day)
  return { entities, several: entities.length > 1, nameOf, entityOf, planned }
}

/** Chooses one of the companies. Shows nothing where there is only one. */
export function EntitySelect({
  value,
  onChange,
  label,
  all,
}: {
  value: string
  onChange: (id: string) => void
  label?: string
  /** Offers all of them together, as the first choice. */
  all?: string
}) {
  const t = useT('common')
  const { entities, several, nameOf } = useLegalEntities()
  if (!several) return null
  return (
    <SelectField
      label={label ?? t('business.which')}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      options={[
        ...(all ? [{ value: '', label: all }] : []),
        ...entities.map((e) => ({ value: e.id, label: nameOf(e) })),
      ]}
    />
  )
}
