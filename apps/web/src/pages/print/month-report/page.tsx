import { ArrowLeft } from 'lucide-react'
import { useNavigate, useParams } from 'react-router'
import { Statement } from '@/features/ledger/statements'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, PrintButton } from '@/shared/ui'
import { PaperHead } from '@/widgets/paper-head'

const lastDay = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}

/** The month on paper for the accountant: profit and loss, balance sheet, trial balance and cash flow. */
export default function MonthReportPage() {
  const { month = '' } = useParams()
  const t = useT('ledger')
  const format = useFormat()
  const navigate = useNavigate()
  const from = `${month}-01`
  const to = lastDay(month)
  return (
    <main className="mx-auto max-w-3xl px-4 py-6 text-black">
      <div className="mb-5 flex justify-between gap-3 print:hidden">
        <Button
          variant="quiet"
          icon={<ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />}
          onClick={() => navigate(-1)}
        >
          {t('common:back')}
        </Button>
        <PrintButton />
      </div>
      <PaperHead period={{ from, to }} />
      <h1 className="mb-1 text-xl font-bold">{t('month.report_title')}</h1>
      <p className="mb-5">{t('month.report_period', { from: format.date(from), to: format.date(to) })}</p>
      {(['pl', 'balance', 'trial', 'flow'] as const).map((kind) => (
        <section key={kind} className="mb-6 grid gap-2">
          <h2 className="text-lg font-semibold">{t(`books.${kind}`)}</h2>
          <Statement kind={kind} from={from} to={to} branchId="" />
        </section>
      ))}
    </main>
  )
}
