import { reservationsApi } from '@mubinflow/contracts'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, useErrorText } from '@/shared/ui'

/** Takes the guest to the restaurant's payment page for what is still owed of the deposit. */
export function PayDeposit({ token, amountFils }: { token: string; amountFils: number }) {
  const t = useT('reservations')
  const format = useFormat()
  const errorText = useErrorText('reservations')
  const pay = useAction(reservationsApi.myDeposit)
  return (
    <div className="grid gap-2">
      <Button
        size="lg"
        busy={pay.isPending || pay.isSuccess}
        onClick={() =>
          pay.mutate({ params: { token } }, { onSuccess: ({ payUrl }) => window.location.assign(payUrl) })
        }
      >
        {t('guest.pay_deposit', { amount: format.money(amountFils) })}
      </Button>
      {pay.error && (
        <p role="alert" className="text-danger">
          {errorText(pay.error)}
        </p>
      )}
    </div>
  )
}
