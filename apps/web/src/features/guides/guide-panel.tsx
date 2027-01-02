import { X } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useT } from '@/shared/i18n'
import { Button, IconButton } from '@/shared/ui'
import { useGuideProgress } from './progress.ts'
import { GUIDES } from './steps.ts'

/** The step being learned, shown above whatever page it opened. */
export function GuidePanel() {
  const t = useT('guides')
  const navigate = useNavigate()
  const [progress, setProgress] = useGuideProgress()
  const steps = progress ? GUIDES[progress.role] : undefined
  const step = steps?.[progress?.step ?? 0]
  if (!progress || !steps || !step) return null

  const go = (index: number) => {
    const next = steps[index]
    if (!next) return setProgress(null)
    setProgress({ role: progress.role, step: index })
    navigate(`/${next.path}`)
  }

  return (
    <aside
      aria-label={t('panel')}
      className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-brand/30 bg-info-soft px-4 py-3 print:hidden"
    >
      <div className="min-w-60 flex-1">
        <p className="text-sm text-ink-soft">{t('step', { n: progress.step + 1, all: steps.length })}</p>
        <p className="font-semibold">{t(`${progress.role}.${step.key}.title`)}</p>
        <p className="text-sm">{t(`${progress.role}.${step.key}.body`)}</p>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="secondary" disabled={progress.step === 0} onClick={() => go(progress.step - 1)}>
          {t('back')}
        </Button>
        <Button onClick={() => go(progress.step + 1)}>
          {progress.step + 1 === steps.length ? t('done') : t('next')}
        </Button>
        <IconButton label={t('close')} onClick={() => setProgress(null)}>
          <X className="size-5" aria-hidden />
        </IconButton>
      </div>
    </aside>
  )
}
