import { reservationsApi } from '@mubinflow/contracts'
import { useEffect, useState } from 'react'
import { ApiError, useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useErrorText } from '@/shared/ui'
import type { GuestPlanTable } from './table-picker.tsx'

/** The table a guest picked and, while the venue keeps it for them, until when. */
export function useTableHold(branchId: string) {
  const errorText = useErrorText('reservations')
  const [table, setTable] = useState<GuestPlanTable | null>(null)
  const [hold, setHold] = useState<{ key: string; until: number } | null>(null)
  const [problem, setProblem] = useState<string>()
  const [left, setLeft] = useState(0)
  const ask = useAction(reservationsApi.onlineHold, { refreshes: [reservationsApi.onlinePlan] })

  useEffect(() => {
    if (!hold) return
    const tick = () => setLeft(Math.max(0, Math.round((hold.until - Date.now()) / 1000)))
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [hold])

  const take = async (when: { date: string; time: string; partySize: number }, next: GuestPlanTable) => {
    setProblem(undefined)
    try {
      const made = await ask.mutateAsync({
        params: { branchId },
        body: { ...when, tableId: next.id, ...(hold ? { holdKey: hold.key } : {}) },
      })
      setHold({ key: made.holdKey, until: Date.parse(made.expiresAt) })
      setTable(next)
    } catch (error) {
      // So many are booking that nothing more is held: the table can still be booked.
      if (error instanceof ApiError && error.code === 'too_many_holds') {
        setHold(null)
        setTable(next)
        return
      }
      setProblem(errorText(error))
    }
  }

  return {
    table,
    key: hold?.key,
    left: hold ? left : null,
    busy: ask.isPending,
    problem,
    take,
    forget: () => {
      setTable(null)
      setHold(null)
      setProblem(undefined)
    },
  }
}

export function HeldNote({ held }: { held: ReturnType<typeof useTableHold> }) {
  const t = useT('reservations')
  if (held.problem)
    return (
      <p role="alert" className="text-danger">
        {held.problem}
      </p>
    )
  if (!held.table) return null
  const { left } = held
  return (
    <p role="status" className="rounded-card border border-brand bg-brand-soft p-3" data-testid="held">
      {left === null
        ? t('plan.chosen', { name: held.table.name })
        : left === 0
          ? t('plan.hold_over', { name: held.table.name })
          : t('plan.held', {
              name: held.table.name,
              left: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`,
            })}
    </p>
  )
}
