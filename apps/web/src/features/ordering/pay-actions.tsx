import type { Check } from '@mubinflow/contracts'
import { TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useSession } from '@/entities/session'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, ConfirmDialog, LinkButton } from '@/shared/ui'

/**
 * The way from a bill to its money. Where a card payment may or may not have gone through, that is said first and
 * more is taken only after a clear yes: the guest must not pay twice.
 */
export function PayActions({ check }: { check: Check }) {
  const t = useT('ordering')
  const format = useFormat()
  const navigate = useNavigate()
  const { can } = useSession()
  const [asking, setAsking] = useState(false)
  const takes = can('payments.take')
  const pay = `/pos/pay/${check.id}`
  if (check.waiting.length > 0) {
    return (
      <>
        <div role="alert" className="grid gap-1 rounded-card border-2 border-warn bg-warn-soft p-3">
          <p className="flex items-center gap-2 font-semibold">
            <TriangleAlert className="size-5" aria-hidden />
            {t('waiting.title')}
          </p>
          <p className="num">
            {check.waiting
              .map((p) =>
                t('waiting.at', {
                  amount: format.money(p.amountFils),
                  time: format.time(p.at),
                  till: p.till ?? t('waiting.no_till'),
                }),
              )
              .join(' ')}
          </p>
        </div>
        {takes && (
          <LinkButton to={pay} size="lg">
            {t('waiting.settle')}
          </LinkButton>
        )}
      </>
    )
  }
  if (check.unsure.length === 0) {
    return takes ? (
      <LinkButton to={pay} size="lg">
        {t('payments:pay.now')}
      </LinkButton>
    ) : null
  }
  const payments = check.unsure
    .map((p) => t('unsure.payment', { amount: format.money(p.amountFils), time: format.time(p.at) }))
    .join(' ')
  return (
    <>
      <div role="alert" className="grid gap-1 rounded-card border-2 border-warn bg-warn-soft p-3">
        <p className="flex items-center gap-2 font-semibold">
          <TriangleAlert className="size-5" aria-hidden />
          {t('unsure.title')}
        </p>
        <p className="num">{payments}</p>
      </div>
      {takes && (
        <>
          <LinkButton to={pay} size="lg">
            {t('unsure.first')}
          </LinkButton>
          <Button size="lg" variant="quiet" onClick={() => setAsking(true)}>
            {t('unsure.again')}
          </Button>
          <ConfirmDialog
            open={asking}
            onClose={() => setAsking(false)}
            onConfirm={() => navigate(pay)}
            title={t('unsure.again')}
            body={`${payments} ${t('unsure.twice')}`}
            action={t('unsure.yes')}
          />
        </>
      )}
    </>
  )
}
