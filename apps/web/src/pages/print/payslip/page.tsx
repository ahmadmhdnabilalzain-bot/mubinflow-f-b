import { peopleApi } from '@mubinflow/contracts'
import { ArrowLeft } from 'lucide-react'
import { useNavigate, useParams } from 'react-router'
import { useSession } from '@/entities/session'
import { PayslipSheet } from '@/features/people/payslip'
import { useApi } from '@/shared/api'
import { useHoldStaffLanguage, useT } from '@/shared/i18n'
import { Button, PrintButton, QueryView } from '@/shared/ui'

export default function PayslipPage() {
  const t = useT('common')
  const { me } = useSession()
  // In the reader's own language, as on their page.
  useHoldStaffLanguage(me.user.id)
  const navigate = useNavigate()
  const { payrollId = '', staffId = '' } = useParams()
  const slip = useApi(peopleApi.payslip, { params: { payrollId, staffId } })
  return (
    <main className="mx-auto max-w-xl px-5 py-6">
      <div className="mb-5 flex justify-between gap-3 print:hidden">
        <Button
          variant="quiet"
          icon={<ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />}
          onClick={() => navigate(-1)}
        >
          {t('back')}
        </Button>
        <PrintButton />
      </div>
      <QueryView query={slip}>{(data) => <PayslipSheet slip={data} />}</QueryView>
    </main>
  )
}
