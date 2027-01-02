import { floorApi, type PlanTable, type VipTable } from '@mubinflow/contracts'
import { useState } from 'react'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { QueryView } from '@/shared/ui'
import { FloorPlan, type TableDecoration } from '@/widgets/floor-plan'

/**
 * The night's VIP tables where they stand in the room: a free one shows its price, a taken one the guest and what
 * is left of the minimum. Touching a table gives it to the caller.
 */
export function VipPlan({
  tables,
  selectedId,
  onSelect,
}: {
  tables: VipTable[]
  selectedId: string | null
  onSelect: (tableId: string) => void
}) {
  const t = useT('nightlife')
  const format = useFormat()
  const localName = useLocalName()
  const plan = useApi(floorApi.getPlan)

  const decorate = (table: PlanTable): TableDecoration => {
    const vip = tables.find((v) => v.tableId === table.id)
    if (!vip) return {}
    const b = vip.booking
    if (!b) {
      const price = format.money(vip.minSpendFils)
      return {
        tone: 'info',
        // Tables are small: whole dirhams fit on one, the full amount is in the description.
        badge: format.number(Math.round(vip.minSpendFils / 100)),
        description: `${t('vip.free')}, ${vip.perPerson ? t('vip.per_person', { amount: price }) : t('vip.minimum', { amount: price })}`,
      }
    }
    if (b.status === 'booked') {
      return { tone: 'warn', badge: b.name, description: `${t('vip.booked')}: ${b.name}` }
    }
    const left =
      b.remainingFils === 0 ? t('vip.reached') : t('vip.remaining', { amount: format.money(b.remainingFils) })
    return {
      tone: b.remainingFils === 0 ? 'brand' : 'warn',
      badge: `${b.name} · ${b.remainingFils === 0 ? '✓' : format.number(Math.ceil(b.remainingFils / 100))}`,
      description: `${b.name}, ${left}`,
    }
  }

  return (
    <QueryView query={plan}>
      {(data) => (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          {data.areas
            .map((area) => ({ area, here: data.tables.filter((x) => x.areaId === area.id) }))
            .filter(({ here }) => here.some((x) => tables.some((v) => v.tableId === x.id)))
            .map(({ area, here }) => (
              <section key={area.id} aria-label={localName(area)}>
                <h3 className="mb-2 font-semibold">{localName(area)}</h3>
                {/* A picture of a real room: never mirrored, and seen from the same corner in both languages. */}
                <div dir="ltr">
                  <FloorPlan
                    tables={here}
                    label={localName(area)}
                    decorate={decorate}
                    selectedIds={selectedId ? [selectedId] : []}
                    onSelect={(table) => {
                      if (tables.some((v) => v.tableId === table.id)) onSelect(table.id)
                    }}
                  />
                </div>
              </section>
            ))}
        </div>
      )}
    </QueryView>
  )
}

/** Which table of the plan is open, forgetting one that is no longer a VIP table tonight. */
export function useSelectedTable(tables: VipTable[]) {
  const [id, setId] = useState<string | null>(null)
  return { selected: tables.find((x) => x.tableId === id) ?? null, select: setId }
}
