import { statusApi, upkeepApi } from '@mubinflow/contracts'
import { CircleAlert, CircleCheck } from 'lucide-react'
import { useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, QueryView } from '@/shared/ui'

/** For anybody who wonders whether it is them or the service. */
export default function StatusPage() {
  const t = useT('operator')
  const { lang } = useI18n()
  const format = useFormat()
  const status = useApi(statusApi.status, { every: 60_000 })
  const uptime = useApi(upkeepApi.uptime, { every: 60_000 })
  const words = useT('upkeep')
  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">{t('status.title')}</h1>
      <QueryView query={status}>
        {({ checks, notices }) => (
          <div className="grid gap-6">
            <p className="text-lg font-medium" role="status">
              {checks.every((c) => c.ok) ? t('status.all_well') : t('status.trouble')}
            </p>
            <ul className="grid gap-2">
              {checks.map((c) => (
                <li
                  key={c.name}
                  className="flex items-center gap-3 rounded-card border border-line bg-surface p-4"
                >
                  {c.ok ? (
                    <CircleCheck className="size-5 text-brand" aria-hidden />
                  ) : (
                    <CircleAlert className="size-5 text-danger" aria-hidden />
                  )}
                  <span className="flex-1">{t(`status.${c.name}`)}</span>
                  <Badge tone={c.ok ? 'good' : 'danger'}>
                    {c.ok ? t('status.working') : t('status.not_working')}
                  </Badge>
                </li>
              ))}
            </ul>
            {uptime.data?.percent != null && uptime.data.since && (
              <section className="grid gap-1 rounded-card border border-line bg-surface p-4">
                <h2 className="font-semibold">{words('uptime.title')}</h2>
                <p className="text-2xl font-semibold num" dir="ltr">
                  {uptime.data.percent.toFixed(2)}%
                </p>
                <p className="text-sm text-ink-soft">
                  {words('uptime.note', {
                    since: format.dateTime(uptime.data.since),
                    minutes: uptime.data.downMinutes,
                  })}
                </p>
                {uptime.data.plannedMinutes > 0 && (
                  <p className="text-sm text-ink-soft">
                    {t('status.planned', { minutes: uptime.data.plannedMinutes })}
                  </p>
                )}
                {uptime.data.targetPercent !== null && (
                  <p className="flex flex-wrap items-center gap-2">
                    {t('status.target', { percent: uptime.data.targetPercent })}
                    <Badge tone={uptime.data.percent >= uptime.data.targetPercent ? 'good' : 'warn'}>
                      {uptime.data.percent >= uptime.data.targetPercent
                        ? t('status.met')
                        : t('status.missed')}
                    </Badge>
                  </p>
                )}
              </section>
            )}
            <section className="grid gap-3">
              <h2 className="font-semibold">{t('status.messages')}</h2>
              {notices.length === 0 && <p className="text-ink-soft">{t('status.nothing_planned')}</p>}
              {notices.map((n) => (
                <article key={n.id} className="rounded-card border border-line bg-surface p-4">
                  <h3 className="flex flex-wrap items-center gap-2 font-medium">
                    <Badge tone={n.kind === 'incident' ? 'danger' : 'info'}>
                      {t(`notice.kind_${n.kind}`)}
                    </Badge>
                    {lang === 'ar' ? n.titleAr : n.titleEn}
                  </h3>
                  <p className="mt-1">{lang === 'ar' ? n.bodyAr : n.bodyEn}</p>
                  <p className="mt-2 text-sm text-ink-soft num">
                    {format.dateTime(n.startsAt)}
                    {n.endsAt && ` – ${format.dateTime(n.endsAt)}`}
                  </p>
                </article>
              ))}
            </section>
          </div>
        )}
      </QueryView>
    </>
  )
}
