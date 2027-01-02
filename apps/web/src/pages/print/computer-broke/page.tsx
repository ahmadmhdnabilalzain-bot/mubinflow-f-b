import { syncApi } from '@mubinflow/contracts'
import { ArrowLeft } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, PrintButton } from '@/shared/ui'

/**
 * One sheet to keep beside the till: what to do when the computer in the venue breaks. It is printed in advance,
 * because by then this page cannot be opened from that computer.
 */
export default function ComputerBrokePage() {
  const t = useT('upkeep')
  const common = useT('common')
  const navigate = useNavigate()
  const localName = useLocalName()
  const { me, branch } = useSession()
  const link = useApi(syncApi.link)
  // On the venue's own computer the cloud is elsewhere; anywhere else this page is the cloud.
  const cloud = link.data?.isVenueServer ? link.data.cloudUrl : window.location.origin
  return (
    <main className="mx-auto max-w-2xl px-6 py-6">
      <div className="mb-5 flex justify-between gap-3 print:hidden">
        <Button
          variant="quiet"
          icon={<ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />}
          onClick={() => navigate(-1)}
        >
          {common('back')}
        </Button>
        <PrintButton />
      </div>
      <h1 className="text-2xl font-semibold">{t('broke.title')}</h1>
      <p className="mt-1 text-ink-soft">
        {localName({ name: me.company.name, nameAr: me.company.legalNameAr })} · {localName(branch)}
      </p>
      <p className="mt-3">{t('broke.calm')}</p>

      <Section title={t('broke.first.title')} steps={[t('broke.first.power'), t('broke.first.restart')]} />
      <Section
        title={t('broke.cloud.title')}
        steps={[
          t('broke.cloud.sell'),
          t('broke.cloud.install'),
          t('broke.cloud.lost'),
          t('broke.cloud.code'),
        ]}
      />
      {cloud && (
        <p className="mt-2">
          {t('broke.cloud.address')} <bdi className="font-semibold">{cloud}</bdi>
        </p>
      )}
      <Section
        title={t('broke.alone.title')}
        steps={[t('broke.alone.drive'), t('broke.alone.install'), t('broke.alone.check')]}
      />

      <h2 className="mt-6 text-lg font-semibold">{t('broke.write.title')}</h2>
      <p className="text-sm text-ink-soft">{t('broke.write.why')}</p>
      {[t('broke.write.key'), t('broke.write.drive'), t('broke.write.help')].map((label) => (
        <p key={label} className="mt-6 border-b border-ink pb-1">
          {label}
        </p>
      ))}
    </main>
  )
}

function Section({ title, steps }: { title: string; steps: string[] }) {
  return (
    <section className="mt-6 break-inside-avoid">
      <h2 className="text-lg font-semibold">{title}</h2>
      <ol className="mt-2 list-decimal space-y-1.5 ps-6">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </section>
  )
}
