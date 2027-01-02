import { localDate } from '@mubinflow/core'
import { useSession } from '@/entities/session'
import { useLocalName, useT } from '@/shared/i18n'
import { DAY, MONTH, useFormat } from '@/shared/i18n/format'
import { SelectField } from '@/shared/ui'

export const todayDate = () => localDate(new Date())

/** The branches a figure can be looked at for. "All branches" only for people who may see all of them. */
export function BranchFilter({
  value,
  onChange,
  permission = 'ledger.view',
}: {
  value: string
  onChange: (branchId: string) => void
  permission?: string
}) {
  const t = useT('ledger')
  const name = useLocalName()
  const { me } = useSession()
  const everywhere = me.permissions.includes(permission)
  if (me.branches.length < 2) return null
  return (
    <SelectField
      label={t('common:branch')}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      options={[
        ...(everywhere ? [{ value: '', label: t('all_branches') }] : []),
        ...me.branches.map((b) => ({ value: b.id, label: name(b) })),
      ]}
    />
  )
}

/** The branch to start with: all of them for people who may see all. */
export function useStartBranch(permission = 'ledger.view'): string {
  const { me, branch } = useSession()
  return me.permissions.includes(permission) ? '' : branch.id
}

/** What an entry was, in the person's words. */
export function useMemoText() {
  const t = useT('ledger')
  const format = useFormat()
  return (entry: { memoKey: string; memo: Record<string, string | number>; note?: string | null }) => {
    const words = Object.entries(entry.memo).map(([key, value]) => [
      key,
      typeof value !== 'string'
        ? value
        : MONTH.test(value)
          ? format.month(value)
          : DAY.test(value)
            ? format.date(value)
            : value,
    ])
    return [t(`memo.${entry.memoKey}`, Object.fromEntries(words)), entry.note].filter(Boolean).join(' · ')
  }
}
