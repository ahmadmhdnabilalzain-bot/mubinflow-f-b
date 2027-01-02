import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button } from './button.tsx'

/** Under a list that is not all there: says how much of it is shown, and shows the rest. Nothing when it is whole. */
export function ShownOf({ shown, total, onAll }: { shown: number; total: number; onAll: () => void }) {
  const t = useT('common')
  const format = useFormat()
  if (total <= shown) return null
  return (
    <p className="flex flex-wrap items-center gap-3 text-sm text-ink-soft" role="status">
      {t('shown_of', { shown: format.number(shown), total: format.number(total) })}
      <Button variant="secondary" size="sm" onClick={onAll} data-no-print>
        {t('show_all')}
      </Button>
    </p>
  )
}
