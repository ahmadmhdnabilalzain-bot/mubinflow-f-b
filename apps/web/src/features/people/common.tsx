import { addDays, localDate } from '@mubinflow/core'
import { Paperclip } from 'lucide-react'
import { useId, useState } from 'react'
import { useVenueLink } from '@/entities/server'
import { fileUrl, uploadFile } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, useErrorText, useToast } from '@/shared/ui'

/** Today in the UAE, as "2027-01-31". */
export const today = () => localDate(new Date())
export const thisMonth = () => today().slice(0, 7)
export const daysAgo = (n: number) => addDays(today(), -n)

/** "7h 30m" */
export function useDuration() {
  const t = useT('people')
  return (minutes: number) => t('hours.value', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
}

/** "January 2027" in the person's language. */
export function useMonthName() {
  const { lang } = useI18n()
  return (month: string) =>
    new Intl.DateTimeFormat(lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-AE', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${month}-01T12:00:00Z`))
}

export function useWeekdayName() {
  const t = useT('people')
  return (date: string) => t(`weekday.${new Date(`${date}T12:00:00Z`).getUTCDay()}`)
}

/** A private file, such as a passport scan or a sick note. Photographs with the camera on phones. */
export function FilePick({
  label,
  value,
  onChange,
}: {
  label: string
  value: string | null
  onChange: (fileId: string | null) => void
}) {
  const t = useT('people')
  const id = useId()
  const toast = useToast()
  const errorText = useErrorText('people')
  const [busy, setBusy] = useState(false)
  const choose = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      onChange((await uploadFile(file, { origin: 'document' })).id)
    } catch (error) {
      toast('error', errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        type="file"
        accept="image/*,application/pdf"
        disabled={busy}
        onChange={(e) => choose(e.target.files?.[0])}
        className="w-full text-sm file:me-3 file:h-11 file:rounded-control file:border file:border-line file:bg-surface file:px-4 file:font-medium file:text-ink"
      />
      {value && (
        <p className="flex items-center gap-2 text-sm text-ink-soft">
          <Paperclip className="size-4" aria-hidden />
          {t('doc.attached')}
          <a
            className="font-medium text-brand underline"
            href={fileUrl(value)}
            target="_blank"
            rel="noreferrer"
          >
            {t('doc.open')}
          </a>
          <Button variant="quiet" size="sm" onClick={() => onChange(null)}>
            {t('common:delete')}
          </Button>
        </p>
      )}
    </div>
  )
}

/** On a venue's own server: staff files are kept in the cloud, so here they are only read. */
export function StaffFilesInCloud({ path }: { path: string }) {
  const t = useT('people')
  const venue = useVenueLink()
  if (!venue) return null
  return (
    <p className="mb-4 rounded-control bg-sunken p-3 print:hidden">
      {t('staff.inCloud')}{' '}
      {venue.cloudUrl && (
        <a className="font-medium text-brand underline" href={`${venue.cloudUrl}/${path}`}>
          {t('common:cloud.open')}
        </a>
      )}
    </p>
  )
}
