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
  const take = () => {
    // Inside a restaurant's own website the payment company's page will not show: it gets a tab of its own, opened at
    // the tap itself so that the browser allows it.
    const tab = window.self === window.top ? null : window.open('', '_blank')
    pay.mutate(
      { params: { token } },
      {
        onSuccess: ({ payUrl }) => (tab ?? window).location.assign(payUrl),
        onError: () => tab?.close(),
      },
    )
  }
  return (
    <div className="grid gap-2">
      <Button size="lg" busy={pay.isPending || pay.isSuccess} onClick={take}>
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
