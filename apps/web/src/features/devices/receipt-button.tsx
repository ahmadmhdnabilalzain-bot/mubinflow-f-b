import { devicesApi } from '@mubinflow/contracts'
import { Printer } from 'lucide-react'
import { useSession } from '@/entities/session'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, useErrorText, useToast } from '@/shared/ui'

/** Puts an invoice or credit note on the receipt printer. */
export function ReceiptPrinterButton({ id, type }: { id: string; type: 'invoice' | 'credit_note' }) {
  const t = useT('devices')
  const toast = useToast()
  const errorText = useErrorText('devices')
  const print = useAction(devicesApi.printReceipt, {
    onDone: ({ jobIds }) =>
      jobIds.length ? toast('done', t('receipt.sent')) : toast('error', t('receipt.none')),
  })
  if (!useSession().can('devices.print')) return null
  return (
    <Button
      variant="secondary"
      busy={print.isPending}
      icon={<Printer className="size-4" aria-hidden />}
      onClick={() =>
        print.mutate(
          { body: type === 'invoice' ? { invoiceId: id } : { creditNoteId: id } },
          { onError: (e) => toast('error', errorText(e)) },
        )
      }
    >
      {t('receipt.print')}
    </Button>
  )
}
