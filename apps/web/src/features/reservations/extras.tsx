import type { BookingVenue } from '@mubinflow/contracts'
import { Minus, Plus } from 'lucide-react'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { IconButton } from '@/shared/ui'

/** Quantities by menu item id. */
export type Picks = Record<string, number>

const KEY = (token: string) => `mf.booking.extras.${token}`

/** Kept on the guest's phone until they are paid: a deposit can come in between. */
export const keepPicks = (token: string, picks: Picks) => {
  if (Object.values(picks).some((qty) => qty > 0)) sessionStorage.setItem(KEY(token), JSON.stringify(picks))
}
export const keptPicks = (token: string): Picks => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY(token)) ?? '{}') as Picks
  } catch {
    return {}
  }
}

/** A set menu, a cake or a bottle, added to the booking. */
export function BookingExtras({
  extras,
  picks,
  onChange,
}: {
  extras: BookingVenue['extras']
  picks: Picks
  onChange: (picks: Picks) => void
}) {
  const t = useT('reservations')
  const format = useFormat()
  const { lang } = useI18n()
  return (
    <fieldset className="grid gap-2">
      <legend className="font-medium">{t('extras.title')}</legend>
      <p className="text-sm text-ink-soft">{t('extras.hint')}</p>
      {extras.map((item) => {
        const name = lang === 'ar' ? (item.nameAr ?? item.name) : item.name
        const qty = picks[item.id] ?? 0
        return (
          <div
            key={item.id}
            data-extra={item.name}
            className="flex items-center gap-2 border-b border-line pb-2"
          >
            <div className="min-w-0 flex-1">
              <p>
                <bdi>{name}</bdi>
              </p>
              <p className="text-sm text-ink-soft">
                {[
                  format.money(item.priceFils),
                  item.allergens.map((a) => t(`ordering:allergen.${a}`)).join(t('list_comma')),
                  item.needsId ? t('extras.id') : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <IconButton
              label={t('ahead.less', { name })}
              disabled={qty === 0}
              onClick={() => onChange({ ...picks, [item.id]: qty - 1 })}
            >
              <Minus className="size-4" aria-hidden />
            </IconButton>
            <output className="w-6 text-center font-semibold num">{qty}</output>
            <IconButton
              label={t('ahead.more', { name })}
              disabled={qty >= 20}
              onClick={() => onChange({ ...picks, [item.id]: qty + 1 })}
            >
              <Plus className="size-4" aria-hidden />
            </IconButton>
          </div>
        )
      })}
    </fieldset>
  )
}
