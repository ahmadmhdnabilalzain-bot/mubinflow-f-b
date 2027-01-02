import { peopleApi } from '@mubinflow/contracts'
import { IdCard } from 'lucide-react'
import { useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Card } from '@/shared/ui'

/** The person's own visa, cards and certificates that run out soon or already have. Nothing when all is well. */
export function MyPapers() {
  const t = useT('people')
  const format = useFormat()
  const papers = useApi(peopleApi.myPapers, { live: ['people'] })
  if (!papers.data?.length) return null
  return (
    <Card title={t('my.papers')}>
      <ul className="grid gap-3">
        {papers.data.map((p) => (
          <li key={p.id} className="flex items-start gap-3">
            <IdCard className="mt-1 size-5 shrink-0 text-warn" aria-hidden />
            <span>
              <span className="block font-medium">{t(`doc.${p.kind}`)}</span>
              <span className="text-warn">
                {t(p.daysLeft < 0 ? 'my.ranOut' : 'my.runsOut', { date: format.date(p.expiresOn) })}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-ink-soft">{t('my.papersHint')}</p>
    </Card>
  )
}
