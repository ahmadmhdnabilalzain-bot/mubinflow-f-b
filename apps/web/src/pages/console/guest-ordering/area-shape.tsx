import type { GeoPoint, ShopZone } from '@mubinflow/contracts'
import { fromKm, toKm } from '@mubinflow/core'
import { useState } from 'react'
import { useT } from '@/shared/i18n'
import { Button, SelectField, TextField } from '@/shared/ui'

type By = 'name' | 'radius' | 'outline'
const SCALES = [2, 5, 10, 25]

/** Who is in a delivery area: anybody who picks its name, those near enough, or those inside a drawn shape. */
export function AreaShape({
  zone,
  centre,
  onChange,
}: {
  zone: ShopZone
  centre: GeoPoint | null
  onChange: (change: Partial<ShopZone>) => void
}) {
  const t = useT('ordering')
  const [by, setBy] = useState<By>(zone.outline ? 'outline' : zone.radiusKm ? 'radius' : 'name')
  const change = (next: By) => {
    setBy(next)
    onChange({ radiusKm: next === 'radius' ? (zone.radiusKm ?? 3) : null, outline: null })
  }
  return (
    <div className="grid gap-2">
      <SelectField
        label={t('guests.area_by')}
        value={by}
        onChange={(e) => change(e.target.value as By)}
        options={(['name', 'radius', 'outline'] as const).map((value) => ({
          value,
          label: t(`guests.by_${value}`),
        }))}
      />
      {by === 'radius' && (
        <TextField
          label={t('guests.radius')}
          inputMode="decimal"
          dir="ltr"
          defaultValue={String(zone.radiusKm ?? '')}
          onChange={(e) => {
            const km = Number(e.target.value.replace(',', '.'))
            if (km >= 0.2 && km <= 100) onChange({ radiusKm: km })
          }}
        />
      )}
      {by === 'outline' && centre && <Drawing zone={zone} centre={centre} onChange={onChange} />}
    </div>
  )
}

/**
 * A square with the branch in its middle, north up. With no map company there is no picture under it, so the rings say
 * how far things are.
 */
function Drawing({
  zone,
  centre,
  onChange,
}: {
  zone: ShopZone
  centre: GeoPoint
  onChange: (change: Partial<ShopZone>) => void
}) {
  const t = useT('ordering')
  const [reach, setReach] = useState(5)
  // Kept here until there are three corners, which is the least that makes a shape.
  const [corners, setCorners] = useState<GeoPoint[]>(zone.outline ?? [])
  const set = (next: GeoPoint[]) => {
    setCorners(next)
    onChange({ outline: next.length >= 3 ? next : null })
  }
  const place = (point: GeoPoint) => {
    const { east, north } = toKm(centre, point)
    return `${east},${-north}`
  }
  return (
    <div className="grid max-w-sm gap-2">
      <p className="text-sm text-ink-soft">{t('guests.draw_help')}</p>
      <SelectField
        label={t('guests.draw_scale')}
        value={String(reach)}
        onChange={(e) => setReach(Number(e.target.value))}
        options={SCALES.map((km) => ({ value: String(km), label: t('guests.km', { count: km }) }))}
      />
      <p className="text-center text-sm" aria-hidden>
        {t('guests.north')} ↑
      </p>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: drawing is by pointing; a distance is the keyboard's way */}
      <svg
        viewBox={`${-reach} ${-reach} ${reach * 2} ${reach * 2}`}
        role="img"
        aria-label={t('guests.draw_label')}
        className="aspect-square w-full touch-manipulation rounded-card border border-line bg-surface"
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          const east = ((e.clientX - box.left) / box.width) * reach * 2 - reach
          const south = ((e.clientY - box.top) / box.height) * reach * 2 - reach
          if (corners.length < 60) set([...corners, fromKm(centre, east, -south)])
        }}
      >
        {[0.25, 0.5, 0.75, 1].map((part) => (
          <circle key={part} r={reach * part} className="fill-none stroke-line" strokeWidth={reach / 200} />
        ))}
        <circle r={reach / 40} className="fill-brand" />
        {corners.length > 0 && (
          <polygon
            points={corners.map(place).join(' ')}
            className="fill-brand/20 stroke-brand"
            strokeWidth={reach / 100}
          />
        )}
        {corners.map((corner) => {
          const [x, y] = place(corner).split(',')
          return (
            <circle key={`${corner.lat},${corner.lng}`} cx={x} cy={y} r={reach / 60} className="fill-brand" />
          )
        })}
      </svg>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm">{t('guests.draw_points', { count: corners.length })}</p>
        <Button variant="secondary" disabled={corners.length === 0} onClick={() => set([])}>
          {t('guests.draw_clear')}
        </Button>
      </div>
    </div>
  )
}
