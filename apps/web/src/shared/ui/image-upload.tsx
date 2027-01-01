import { ImagePlus, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'
import { fileUrl, uploadFile } from '../api/client.ts'
import { useT } from '../i18n/index.tsx'
import { IconButton } from './button.tsx'
import { Loading, useErrorText, useToast } from './feedback.tsx'

/** Pick or photograph a picture. Stored as public, because guests see menu pictures and logos without signing in. */
export function ImageUpload({
  label,
  value,
  onChange,
}: {
  label: string
  value: string | null
  onChange: (fileId: string | null) => void
}) {
  const t = useT('common')
  const id = useId()
  const toast = useToast()
  const errorText = useErrorText()
  const [busy, setBusy] = useState(false)
  const choose = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      onChange((await uploadFile(file, { isPublic: true })).id)
    } catch (error) {
      toast('error', errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid gap-1.5">
      <span className="text-sm font-medium" id={`${id}-label`}>
        {label}
      </span>
      <div className="relative size-36 overflow-hidden rounded-card border border-line bg-sunken focus-within:outline-3 focus-within:outline-brand">
        {busy ? (
          <Loading />
        ) : value ? (
          <img src={fileUrl(value, 320)} alt="" className="size-full object-cover" />
        ) : null}
        {!busy && (
          <label
            htmlFor={id}
            className="absolute inset-0 grid cursor-pointer place-items-center text-ink-soft hover:bg-black/5"
          >
            <span className="sr-only">{label}</span>
            {!value && <ImagePlus className="size-8" aria-hidden />}
          </label>
        )}
        <input
          id={id}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => choose(e.target.files?.[0])}
        />
        {value && !busy && (
          <IconButton
            label={t('delete')}
            size="sm"
            className="absolute end-1.5 top-1.5 bg-surface/90"
            onClick={() => onChange(null)}
          >
            <Trash2 className="size-4" aria-hidden />
          </IconButton>
        )}
      </div>
    </div>
  )
}
