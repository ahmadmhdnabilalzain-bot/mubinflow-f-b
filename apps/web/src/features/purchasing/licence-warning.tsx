import type { LapsedSupplier } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { TextField } from '@/shared/ui'

/** Says that the supplier's licence has run out and, where that blocks, asks the approver why. */
export function LicenceWarning({
  supplierId,
  reason,
  onReason,
  lapsedSuppliers,
}: {
  supplierId: string
  reason: string
  onReason: (reason: string) => void
  lapsedSuppliers: readonly LapsedSupplier[]
}) {
  const t = useT('purchasing')
  const format = useFormat()
  const { can } = useSession()
  const lapsed = lapsedSuppliers.find((s) => s.supplierId === supplierId)
  if (!lapsed) return null
  return (
    <div role="alert" className="grid gap-2 rounded-card border border-warn bg-warn-soft p-3">
      {lapsed.approval !== 'approved' && <p className="font-medium">{t(`licence.${lapsed.approval}`)}</p>}
      {lapsed.expiredOn && (
        <p className="font-medium">
          {t(lapsed.blocks ? 'licence.lapsed_blocked' : 'licence.lapsed', {
            date: format.date(lapsed.expiredOn),
          })}
        </p>
      )}
      {lapsed.blocks && can('purchasing.approve_order') && (
        <TextField label={t('licence.override')} value={reason} onChange={(e) => onReason(e.target.value)} />
      )}
    </div>
  )
}
