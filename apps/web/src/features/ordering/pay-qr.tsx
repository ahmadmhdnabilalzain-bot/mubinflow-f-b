import { orderingApi } from '@mubinflow/contracts'
import { useCustomerDisplay } from '@/features/devices/customer-display.ts'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Dialog, QrCode, QueryView } from '@/shared/ui'

/**
 * The code for one bill, big enough to hold out to a guest. It follows the bill: when the guest pays, the screens
 * behind it hear of it by themselves.
 */
export function PayQrDialog({ checkId, onClose }: { checkId: string; onClose: () => void }) {
  const t = useT('ordering')
  const format = useFormat()
  const qr = useApi(orderingApi.payQr, { params: { id: checkId }, live: ['payments', 'ordering'] })
  const url = qr.data?.url ?? null
  useCustomerDisplay({
    mode: url ? 'pay' : 'idle',
    lines: [],
    totalFils: qr.data?.openFils ?? 0,
    ...(url ? { payUrl: url } : {}),
  })
  return (
    <Dialog open onClose={onClose} title={t('qr.title')} size="sm">
      <QueryView query={qr}>
        {(data) =>
          data.url ? (
            <div className="grid justify-items-center gap-3 text-center">
              <p className="text-3xl font-bold num">{format.money(data.openFils)}</p>
              <QrCode value={data.url} className="w-full max-w-72" />
              <p>{t('qr.scan')}</p>
              <p role="status" className="text-ink-soft">
                {t('qr.waiting')}
              </p>
            </div>
          ) : (
            <p>{t(`qr.why_${data.why ?? 'off'}`)}</p>
          )
        }
      </QueryView>
    </Dialog>
  )
}
