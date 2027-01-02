import { orderingApi } from '@mubinflow/contracts'
import { Printer } from 'lucide-react'
import { useParams } from 'react-router'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import ar from '@/shared/i18n/locales/devices/ar.json'
import en from '@/shared/i18n/locales/devices/en.json'
import { Button, QueryView } from '@/shared/ui'

/** The slip for the bag, for a browser printer, in both languages. */
export default function OfferSlipPage() {
  const t = useT('ordering')
  const { orderId = '' } = useParams()
  const slip = useApi(orderingApi.offerSlip, { params: { id: orderId } })
  return (
    <main className="mx-auto grid max-w-sm gap-4 p-4 print:m-0 print:max-w-none print:p-1">
      <QueryView query={slip}>
        {(data) => {
          const percent = String(data.percentBp / 100)
          const until = data.expiresOn.split('-').reverse().join('/')
          return (
            <>
              <Button
                size="lg"
                className="print:hidden"
                icon={<Printer className="size-5" aria-hidden />}
                onClick={() => window.print()}
              >
                {t('pack.print')}
              </Button>
              <section className="grid justify-items-center gap-1 text-center">
                <p className="text-2xl font-bold" dir="ltr">
                  {en['paper.offer_off'].replace('{percent}', percent)}
                </p>
                <p className="text-2xl font-bold" dir="rtl">
                  {ar['paper.offer_off'].replace('{percent}', percent)}
                </p>
                {data.textEn && <p dir="ltr">{data.textEn}</p>}
                {data.textAr && <p dir="rtl">{data.textAr}</p>}
                <p className="my-2 text-3xl font-bold tracking-widest" dir="ltr">
                  {data.code}
                </p>
                <p dir="ltr">
                  {en['paper.offer_until']} {until}
                </p>
                <p dir="rtl">
                  {ar['paper.offer_until']} {until}
                </p>
                <p className="text-sm break-all" dir="ltr">
                  {data.shopUrl}
                </p>
                <p className="text-sm">{en['paper.offer_how']}</p>
                <p className="text-sm" dir="rtl">
                  {ar['paper.offer_how']}
                </p>
              </section>
            </>
          )
        }}
      </QueryView>
    </main>
  )
}
