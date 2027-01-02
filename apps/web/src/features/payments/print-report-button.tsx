import { paymentsApi } from '@mubinflow/contracts'
import { Printer } from 'lucide-react'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, useErrorText, useToast } from '@/shared/ui'

/** Puts this report on the receipt printer. */
export function PrintReportButton({ of }: { of: { shiftId: string } | { day: string } }) {
  const t = useT('devices')
  const toast = useToast()
  const errorText = useErrorText('payments')
  const print = useAction(paymentsApi.printReport, {
    onDone: ({ jobIds }) =>
      jobIds.length ? toast('done', t('receipt.sent')) : toast('error', t('receipt.none')),
  })
  return (
    <div data-no-print>
      <Button
        size="lg"
        variant="secondary"
        busy={print.isPending}
        icon={<Printer className="size-5" aria-hidden />}
        onClick={() => print.mutate({ body: of }, { onError: (e) => toast('error', errorText(e)) })}
      >
        {t('receipt.print')}
      </Button>
    </div>
  )
}
