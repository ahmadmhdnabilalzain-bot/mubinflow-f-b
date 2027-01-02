import { catalogApi, type VenueType } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { SelectField, TextField } from '@/shared/ui'

export const HOTEL: readonly VenueType[] = ['hotel_outlet', 'beach_club']

export const todayDate = () => localDate(new Date())

/** A whole number typed with the digits of the keyboard; empty is nothing yet. */
export function CountField({
  label,
  hint,
  value,
  onChange,
  size,
}: {
  label: string
  hint?: string
  value: number | null
  onChange: (value: number | null) => void
  size?: 'lg'
}) {
  return (
    <TextField
      label={label}
      hint={hint}
      inputMode="numeric"
      dir="ltr"
      className={size === 'lg' ? '[&_input]:h-14 [&_input]:text-xl' : undefined}
      value={value ?? ''}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '').slice(0, 7)
        onChange(digits === '' ? null : Number(digits))
      }}
    />
  )
}

/** Picks one thing off the menu, with its price, for packs that sell menu items. */
export function ItemPicker({
  label,
  hint,
  value,
  onChange,
  optional,
  only,
}: {
  label: string
  hint?: string
  value: string
  onChange: (id: string) => void
  /** Shows "None" as a choice. */
  optional?: boolean
  only?: 'weight' | 'portion'
}) {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const menu = useApi(catalogApi.sellableMenu, { query: { channel: 'counter' }, live: ['catalog'] })
  const items = (menu.data?.items ?? []).filter((i) => !only || i.soldBy === only)
  return (
    <SelectField
      label={label}
      hint={hint}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={optional ? t('none') : t('choose_item')}
      options={items.map((i) => ({
        value: i.id,
        label: i.priceFils === null ? name(i) : `${name(i)} · ${format.money(i.priceFils)}`,
      }))}
    />
  )
}
