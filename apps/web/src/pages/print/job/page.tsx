import { devicesApi } from '@mubinflow/contracts'
import { ArrowLeft } from 'lucide-react'
import { useNavigate, useParams } from 'react-router'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, PrintButton, QueryView } from '@/shared/ui'

/** A page exactly as the receipt or kitchen printer would print it, for the browser's printer when that one cannot. */
export default function PrintJobPage() {
  const { id = '' } = useParams()
  const t = useT('devices')
  const navigate = useNavigate()
  const page = useApi(devicesApi.jobPicture, { params: { id } })
  return (
    <main className="mx-auto max-w-[80mm] p-2 text-black">
      <div className="mb-4 flex justify-between gap-2 print:hidden">
        <Button
          variant="secondary"
          size="lg"
          onClick={() => navigate(-1)}
          icon={<ArrowLeft className="size-5 rtl:-scale-x-100" aria-hidden />}
        >
          {t('common:back')}
        </Button>
        <PrintButton />
      </div>
      <style>{'@page { size: 80mm auto; margin: 3mm }'}</style>
      <QueryView query={page}>
        {(data) => <img className="w-full" src={`data:image/png;base64,${data.png}`} alt={data.title} />}
      </QueryView>
    </main>
  )
}
