import { identityApi } from '@mubinflow/contracts'
import { Link } from 'react-router'
import { useAccount } from '@/entities/account'
import { useSession } from '@/entities/session'
import { useAction } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { Button } from '@/shared/ui'

const TONES = {
  info: 'bg-info-soft text-info',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger',
} as const

function Line({ tone, children }: { tone: keyof typeof TONES; children: React.ReactNode }) {
  return (
    <div
      role="status"
      className={cx('flex flex-wrap items-center justify-center gap-x-3 px-4 py-2 text-sm', TONES[tone])}
    >
      {children}
    </div>
  )
}

/** Says ahead what will change with the account, and what the seller has to tell everybody. */
export function AccountBanner() {
  const t = useT('operator')
  const { lang } = useI18n()
  const format = useFormat()
  const account = useAccount()
  const { me, can } = useSession()
  const leave = useAction(identityApi.logout, { onDone: () => window.location.assign('/login') })
  if (!account) return null
  const manage = can('operator.manage_subscription') && (
    <Link to="/settings/subscription" className="font-medium underline underline-offset-4">
      {t('banner.open')}
    </Link>
  )
  return (
    <div className="print:hidden">
      {account.support && (
        <Line tone="warn">
          <strong>{t('banner.support', { company: me.company.name })}</strong>
          <Button size="sm" variant="secondary" busy={leave.isPending} onClick={() => leave.mutate({})}>
            {t('banner.support_leave')}
          </Button>
        </Line>
      )}
      {account.level !== 'full' && (
        <Line tone="danger">
          <strong>{t(`level.${account.level}_body`)}</strong>
          {manage}
        </Line>
      )}
      {account.warnings.map((w) => (
        <Line key={w.code} tone="warn">
          <span>{t(`warning.${w.code}`, { date: format.date(w.on) })}</span>
          {manage}
        </Line>
      ))}
      {account.notices.map((n) => (
        <Line key={n.id} tone={n.kind === 'incident' ? 'danger' : 'info'}>
          <strong>{lang === 'ar' ? n.titleAr : n.titleEn}</strong>
          <span>{lang === 'ar' ? n.bodyAr : n.bodyEn}</span>
          {n.kind === 'maintenance' && (
            <span className="num">
              {format.dateTime(n.startsAt)}
              {n.endsAt && ` – ${format.time(n.endsAt)}`}
            </span>
          )}
        </Line>
      ))}
    </div>
  )
}
