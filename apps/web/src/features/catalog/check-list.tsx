import type { CheckProblem } from '@mubinflow/contracts'
import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Card } from '@/shared/ui'

/** What is missing before guests should see the menu, each line with a way to fix it. */
export function CheckList({
  problems,
  onMenu,
  live = false,
}: {
  problems: CheckProblem[]
  onMenu: () => void
  live?: boolean
}) {
  const t = useT('catalog')
  const localName = useLocalName()
  const format = useFormat()
  const errors = problems.filter((p) => p.severity === 'error').length

  if (problems.length === 0) {
    return (
      <p className="flex items-center gap-2 rounded-card border border-line bg-surface px-5 py-4">
        <CircleCheck className="size-5 text-brand" aria-hidden />
        {t('check.none')}
      </p>
    )
  }
  const link = 'font-medium text-brand underline underline-offset-4'
  return (
    <Card
      title={
        errors
          ? t('check.title', { count: errors })
          : t(live ? 'check.warnings_live' : 'check.warnings_title')
      }
    >
      <ul className="grid max-h-80 gap-2.5 overflow-y-auto" data-testid="check-list">
        {problems.map((p) => (
          <li key={`${p.code}-${p.id}`} className="flex flex-wrap items-baseline gap-x-2">
            {p.severity === 'error' ? (
              <CircleAlert
                className="size-4 shrink-0 self-center text-danger"
                aria-label={t('check.error')}
              />
            ) : (
              <TriangleAlert
                className="size-4 shrink-0 self-center text-warn"
                aria-label={t('check.warning')}
              />
            )}
            {p.kind === 'item' ? (
              <Link className={link} to={`/menu/items/${p.id}`}>
                {localName(p)}
              </Link>
            ) : p.kind === 'group' ? (
              <Link className={link} to={`/menu/options?group=${p.id}`}>
                {localName(p)}
              </Link>
            ) : p.kind === 'menu' ? (
              <button type="button" className={link} onClick={onMenu}>
                {localName(p)}
              </button>
            ) : (
              <a className={link} href={`#section-${p.id}`}>
                {localName(p)}
              </a>
            )}
            <span>
              {t(`check.${p.code}`, { date: p.date ? format.date(p.date) : '', other: p.other ?? '' })}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}
