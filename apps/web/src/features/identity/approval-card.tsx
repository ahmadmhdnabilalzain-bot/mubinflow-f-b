import { type ApprovalRequestRow, identityApi, PERMISSIONS, type Permission } from '@mubinflow/contracts'
import { useAction } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, useErrorText, useToast } from '@/shared/ui'

/** One question of a member of staff, with the dish and the money, and the two answers. */
export function ApprovalCard({ row }: { row: ApprovalRequestRow }) {
  const t = useT('identity')
  const localName = useLocalName()
  const { lang } = useI18n()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('identity')
  const decide = useAction(identityApi.decideApproval, { refreshes: [identityApi.waitingApprovals] })
  const answer = (approve: boolean) =>
    decide.mutate(
      { params: { id: row.id }, body: { approve } },
      { onError: (e) => toast('error', errorText(e)) },
    )
  const { fromFils = null, toFils = null } = row.subject ?? {}
  const amount = row.figures.amountFils ?? row.subject?.amountFils ?? null
  const stake = [
    row.subject ? localName(row.subject) : null,
    fromFils === null || toFils === null
      ? amount === null
        ? null
        : format.money(amount)
      : t('approvals.from_to', { from: format.money(fromFils), to: format.money(toFils) }),
    row.figures.percentBp === undefined ? null : format.percent(row.figures.percentBp),
    row.figures.reason,
  ]
  return (
    <Card>
      <p className="text-lg font-semibold">
        {PERMISSIONS[row.permission as Permission]?.[lang] ?? row.permission}
      </p>
      <p className="text-ink-soft">
        {[row.requestedName, row.what, format.time(row.askedAt)].filter(Boolean).join(' · ')}
      </p>
      <p className="text-xl font-semibold">{stake.filter(Boolean).join(' · ')}</p>
      <div className="mt-3 flex gap-3">
        <Button size="lg" busy={decide.isPending} onClick={() => answer(true)}>
          {t('approvals.approve')}
        </Button>
        <Button size="lg" variant="secondary" disabled={decide.isPending} onClick={() => answer(false)}>
          {t('approvals.refuse')}
        </Button>
      </div>
    </Card>
  )
}
