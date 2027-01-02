import { purchasingApi, type SupplierOrderView } from '@mubinflow/contracts'
import { Check } from 'lucide-react'
import { useParams } from 'react-router'
import { GuestPage } from '@/features/guests/guest-chrome'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, QueryView, useErrorText } from '@/shared/ui'

/** What a supplier sees from the link in an email or a WhatsApp message: the order, and one button. */
export default function SupplierOrderPage() {
  const { token = '' } = useParams()
  const order = useApi(purchasingApi.supplierOrder, { params: { token } })
  return (
    <GuestPage>
      <QueryView query={order}>{(data) => <Order token={token} order={data} />}</QueryView>
    </GuestPage>
  )
}

function Order({ token, order }: { token: string; order: SupplierOrderView }) {
  const t = useT('purchasing')
  const format = useFormat()
  const errorText = useErrorText('purchasing')
  const confirm = useAction(purchasingApi.confirmOrder, { refreshes: [purchasingApi.supplierOrder] })
  const confirmed = order.confirmedAt ?? confirm.data?.confirmedAt
  return (
    <>
      <div className="grid gap-1 text-center">
        <h1 className="text-2xl font-semibold">{t('supplier_page.title', { number: order.number })}</h1>
        <p className="text-ink-soft">
          {order.companyName} · {order.branchName}
        </p>
        <p>{t('supplier_page.to', { supplier: order.supplierName })}</p>
      </div>
      <ul className="grid gap-2 rounded-card border border-line bg-surface p-4">
        {order.lines.map((l) => (
          <li key={`${l.name}:${l.packName}`} className="flex justify-between gap-3">
            <span>{l.name}</span>
            <bdi className="num font-medium">
              {t('orders.packs', { count: format.number(l.packs / 1_000), pack: l.packName })}
            </bdi>
          </li>
        ))}
      </ul>
      {order.expectedOn && <p>{t('message.date', { date: format.date(order.expectedOn) })}</p>}
      {order.note && <p>{order.note}</p>}
      {confirm.error && (
        <p role="alert" className="text-danger">
          {errorText(confirm.error)}
        </p>
      )}
      {order.cancelled ? (
        <p role="status" className="text-center font-medium text-warn">
          {t('supplier_page.cancelled')}
        </p>
      ) : confirmed ? (
        <p role="status" className="text-center font-medium">
          {t('supplier_page.thanks')}
        </p>
      ) : (
        <Button
          size="lg"
          icon={<Check className="size-5" aria-hidden />}
          busy={confirm.isPending}
          onClick={() => confirm.mutate({ params: { token } })}
        >
          {t('supplier_page.confirm')}
        </Button>
      )}
    </>
  )
}
