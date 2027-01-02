import type { PictureOrigin } from '@mubinflow/contracts'
import { BookImage, Camera } from 'lucide-react'
import { useState } from 'react'
import { useDishPhoto } from '@/features/library/photo'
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
  const [touch] = useState(() => window.matchMedia('(any-pointer: coarse)').matches)
  const photo = useDishPhoto((fileId) => onChange({ fileId, origin: 'own' }))
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="grid gap-2">
        <ImageUpload
          label={t('picture.label')}
          value={value?.fileId ?? null}
          onChange={(fileId) => {
            if (!fileId) return onChange(null)
            onChange({ fileId, origin: 'own' })
            photo.crop(fileId)
          }}
        />
        {/* On a phone or tablet this opens the camera straight away. A laptop has nothing to open. */}
        {touch && (
          <label className="inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-control border border-line bg-surface px-3 text-sm font-medium focus-within:outline-3 focus-within:outline-brand hover:bg-sunken">
            <Camera className="size-4" aria-hidden />
            {photo.busy ? t('picture.working') : t('picture.take')}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              disabled={photo.busy}
              onChange={(e) => {
                photo.take(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
        )}
        {photo.taken && value && value.fileId !== photo.taken && (
          <Button variant="quiet" size="sm" onClick={photo.asTaken}>
            {t('picture.as_taken')}
          </Button>
        )}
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
