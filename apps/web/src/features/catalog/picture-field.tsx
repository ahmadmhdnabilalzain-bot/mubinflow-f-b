import type { PictureOrigin } from '@mubinflow/contracts'
import { BookImage } from 'lucide-react'
import { useT } from '@/shared/i18n'
import { Button, ImageUpload, SelectField, TextField } from '@/shared/ui'

export interface PictureValue {
  fileId: string
  origin: PictureOrigin
  credit?: string | null | undefined
}

/** The picture of a dish and where it came from. */
export function PictureField({
  value,
  onChange,
  onLibrary,
  error,
}: {
  value: PictureValue | null
  onChange: (value: PictureValue | null) => void
  /** Opens the dish library, which fills the picture, names and allergens. */
  onLibrary?: () => void
  error?: string | undefined
}) {
  const t = useT('catalog')
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="grid gap-2">
        <ImageUpload
          label={t('picture.label')}
          value={value?.fileId ?? null}
          onChange={(fileId) => onChange(fileId ? { fileId, origin: 'own' } : null)}
        />
        {onLibrary && (
          <Button
            variant="secondary"
            size="sm"
            onClick={onLibrary}
            icon={<BookImage className="size-4" aria-hidden />}
          >
            {t('picture.library')}
          </Button>
        )}
      </div>
      {value && (
        <div className="grid min-w-52 flex-1 gap-3">
          <SelectField
            label={t('picture.origin')}
            hint={value.origin === 'ai' ? t('picture.ai_hint') : undefined}
            options={(['own', 'licensed', 'ai'] as const).map((o) => ({
              value: o,
              label: t(`origin.${o}`),
            }))}
            value={value.origin}
            onChange={(e) => onChange({ ...value, origin: e.target.value as PictureOrigin })}
          />
          {value.origin !== 'own' && (
            <TextField
              label={t('picture.credit')}
              error={error}
              value={value.credit ?? ''}
              onChange={(e) => onChange({ ...value, credit: e.target.value })}
            />
          )}
        </div>
      )}
    </div>
  )
}
