import type { RoomElementKind } from '@mubinflow/contracts'
import { AppWindow, DoorOpen, GlassWater, Music, Sprout, Toilet, TrendingUp, Waves } from 'lucide-react'
import type { ComponentType } from 'react'
import { cx } from '@/shared/lib/cx'

/**
 * How each thing of a room looks on the plan. The only place that decides it: the plan is data, so the whole look
 * can be changed here without touching a saved room.
 */
export const ELEMENT_LOOK: Record<
  RoomElementKind,
  { className: string; icon?: ComponentType<{ className?: string; 'aria-hidden'?: boolean }> }
> = {
  wall: { className: 'bg-ink-soft' },
  window: { className: 'bg-info-soft border-2 border-info', icon: AppWindow },
  door: { className: 'bg-surface border-2 border-dashed border-ink-soft', icon: DoorOpen },
  bar: { className: 'bg-brand-soft border-2 border-brand rounded-control', icon: GlassWater },
  stage: { className: 'bg-surface border-4 border-double border-ink-soft', icon: Music },
  pool: { className: 'bg-info-soft border-2 border-info rounded-card', icon: Waves },
  stairs: { className: 'bg-surface border-2 border-line stairs', icon: TrendingUp },
  toilets: { className: 'bg-surface border-2 border-ink-soft', icon: Toilet },
  plant: { className: 'bg-brand-soft border border-line rounded-full', icon: Sprout },
}

export function ElementShape({ kind, upright }: { kind: RoomElementKind; upright: number }) {
  const look = ELEMENT_LOOK[kind]
  const Icon = look.icon
  return (
    <span className={cx('grid size-full place-items-center overflow-hidden', look.className)}>
      {Icon && (
        <span className="grid text-ink-soft" style={{ transform: `rotate(${-upright}deg)` }}>
          <Icon className="size-5" aria-hidden />
        </span>
      )}
    </span>
  )
}
