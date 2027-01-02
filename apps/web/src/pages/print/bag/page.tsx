import { orderingApi } from '@mubinflow/contracts'
import { Printer } from 'lucide-react'
import { useParams } from 'react-router'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import ar from '@/shared/i18n/locales/ordering/ar.json'
import en from '@/shared/i18n/locales/ordering/en.json'
import { Button, QueryView } from '@/shared/ui'

const EN: Record<string, string> = en
const AR: Record<string, string> = ar

/** Bag labels for a browser printer, one to a page, in both languages. */
export default function BagLabelsPage() {
  const t = useT('ordering')
  const { orderId = '' } = useParams()
  const packing = useApi(orderingApi.packing, { params: { id: orderId } })
  const both = (key: string) => `${EN[key]} / ${AR[key]}`
  return (
    <main className="mx-auto grid max-w-md gap-4 p-4 print:m-0 print:max-w-none print:gap-0 print:p-0">
      <style>{'@page { size: 60mm 40mm; margin: 0 }'}</style>
      <QueryView query={packing}>
        {(data) => (
          <>
            <Button
              size="lg"
              className="print:hidden"
              icon={<Printer className="size-5" aria-hidden />}
              onClick={() => window.print()}
            >
              {t('pack.print')}
            </Button>
            {Array.from({ length: data.bags }, (_, i) => i + 1).map((bag) => (
              <section
                key={bag}
                className="grid break-after-page justify-items-center rounded-card border border-line p-3 text-center print:border-0 print:p-1"
              >
                <p className="text-3xl font-bold">#{data.orderNumber}</p>
                {data.customerName && <p className="text-xl">{data.customerName}</p>}
                <p>{both(`channel.${data.channel}`)}</p>
                <p className="text-xl font-bold" dir="ltr">
                  {EN['pack.bag']} {bag} {EN['pack.of']} {data.bags}
                </p>
                <p className="text-xl font-bold" dir="rtl">
                  {AR['pack.bag']} {bag} {AR['pack.of']} {data.bags}
                </p>
                {data.allergies.length > 0 && (
                  <p className="font-bold">
                    <span dir="ltr" className="block">
                      {EN['pack.allergy']}: {data.allergies.map((a) => EN[`allergen.${a}`]).join(', ')}
                    </span>
                    <span dir="rtl" className="block">
                      {AR['pack.allergy']}: {data.allergies.map((a) => AR[`allergen.${a}`]).join('، ')}
                    </span>
                  </p>
                )}
              </section>
            ))}
          </>
        )}
      </QueryView>
    </main>
  )
}
