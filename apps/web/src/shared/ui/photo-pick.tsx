import { Camera } from 'lucide-react'
import { useRef } from 'react'
import { useT } from '../i18n/index.tsx'
import { Button } from './button.tsx'

/**
 * Takes or chooses a picture with a button in the person's language. The browser's own file button speaks the
 * browser's language, which is often not the screen's.
 */
export function PhotoPick({
  label,
  file,
  accept = 'image/*',
  onPick,
}: {
  label: string
  file: File | null
  accept?: string
  onPick: (file: File | null) => void
}) {
  const t = useT('common')
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="grid gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="lg"
          variant="secondary"
          icon={<Camera className="size-5" aria-hidden />}
          onClick={() => input.current?.click()}
        >
          {t('take_picture')}
        </Button>
        {file && <bdi className="break-all text-sm text-ink-soft">{file.name}</bdi>}
      </div>
      <input
        ref={input}
        hidden
        type="file"
        aria-label={label}
        accept={accept}
        capture="environment"
        onChange={(e) => onPick(e.target.files?.[0] ?? null)}
      />
    </div>
  )
}
