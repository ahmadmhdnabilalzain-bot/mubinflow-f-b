import { Camera, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { fileUrl, uploadFile } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { IconButton, Loading, TextField, useErrorText, useToast } from '@/shared/ui'

export interface Refusal {
  reason: string
  photoFileIds: string[]
}

/** Why goods are not taken, with pictures from the phone's camera. */
export function RefusalFields({ value, onChange }: { value: Refusal; onChange: (value: Refusal) => void }) {
  const t = useT('stock')
  const toast = useToast()
  const errorText = useErrorText('stock')
  const [busy, setBusy] = useState(false)
  const add = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    try {
      const ids: string[] = []
      for (const file of [...files].slice(0, 6 - value.photoFileIds.length)) {
        ids.push((await uploadFile(file, { origin: 'document' })).id)
      }
      onChange({ ...value, photoFileIds: [...value.photoFileIds, ...ids] })
    } catch (error) {
      toast('error', errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid gap-3">
      <TextField
        label={t('transfers.why')}
        value={value.reason}
        onChange={(e) => onChange({ ...value, reason: e.target.value })}
      />
      <div className="flex flex-wrap items-center gap-3">
        {value.photoFileIds.map((id, i) => (
          <span key={id} className="relative">
            <img
              src={fileUrl(id, 160)}
              alt={t('transfers.photo', { number: i + 1 })}
              className="size-24 rounded-card border border-line object-cover"
            />
            <IconButton
              label={t('transfers.photo_remove', { number: i + 1 })}
              className="absolute end-1 top-1 bg-surface/90"
              onClick={() => onChange({ ...value, photoFileIds: value.photoFileIds.filter((x) => x !== id) })}
            >
              <Trash2 className="size-4" aria-hidden />
            </IconButton>
          </span>
        ))}
        {busy && <Loading />}
        <label className="inline-flex min-h-14 cursor-pointer items-center gap-2 rounded-control border border-line px-4 font-medium focus-within:outline-3 focus-within:outline-brand">
          <Camera className="size-5" aria-hidden />
          {t('transfers.add_photo')}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            className="sr-only"
            onChange={(e) => {
              add(e.target.files)
              e.target.value = ''
            }}
          />
        </label>
      </div>
    </div>
  )
}
