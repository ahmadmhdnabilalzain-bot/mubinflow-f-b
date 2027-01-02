import type { PlasticWarning } from '@mubinflow/contracts'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'

/** Says that the law no longer allows this packaging here. A warning: the venue decides what it accepts. */
export function PlasticBanWarning({ ban }: { ban: PlasticWarning }) {
  const t = useT('purchasing')
  const format = useFormat()
  const key = ban.thicknessUnknown
    ? 'orders.banned_unknown'
    : ban.underMicrons
      ? 'orders.banned_thin'
      : 'orders.banned'
  return (
    <p className="text-sm text-danger">
      {t(key, { date: format.date(ban.since), source: ban.source, microns: ban.underMicrons ?? 0 })}
    </p>
  )
}
