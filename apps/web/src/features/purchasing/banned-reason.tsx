import type { PlasticWarning } from '@mubinflow/contracts'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import { TextField } from '@/shared/ui'

/** Asks for the reason where something on the order or delivery may not be supplied here. */
export function BannedReason({
  ingredientIds,
  banned,
  reason,
  onReason,
}: {
  ingredientIds: readonly string[]
  banned: readonly PlasticWarning[]
  reason: string
  onReason: (reason: string) => void
}) {
  const t = useT('purchasing')
  const { can } = useSession()
  // A bag whose thickness nobody wrote down is only warned about.
  if (!banned.some((b) => !b.thicknessUnknown && ingredientIds.includes(b.ingredientId))) return null
  return (
    <div role="alert" className="grid gap-2 rounded-card border border-warn bg-warn-soft p-3">
      <p className="font-medium">{t('banned.blocked')}</p>
      {can('purchasing.approve_order') && (
        <TextField label={t('banned.override')} value={reason} onChange={(e) => onReason(e.target.value)} />
      )}
    </div>
  )
}
