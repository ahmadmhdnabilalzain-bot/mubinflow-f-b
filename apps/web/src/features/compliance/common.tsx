import type { BranchReadiness, ComplianceItem } from '@mubinflow/contracts'
import { CircleAlert, CircleCheck, Paperclip, Trash2 } from 'lucide-react'
import { useCallback, useId, useState } from 'react'
import { useSupplierName } from '@/entities/supplier'
import { fileUrl, uploadFile } from '@/shared/api/client'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { Badge, IconButton, useErrorText, useToast } from '@/shared/ui'

/** Rule texts arrive from the server in both languages. */
export function useText() {
  const { lang } = useI18n()
  return useCallback((text: { en: string; ar: string }) => (lang === 'ar' ? text.ar : text.en), [lang])
}

/** What arrived and from whom, in the reader's language. */
export function useBatchNames() {
  const localName = useLocalName()
  const supplier = useSupplierName()
  return {
    supplier,
    ingredient: (b: { ingredientName: string | null; ingredientNameAr: string | null }) =>
      localName({ name: b.ingredientName ?? '', nameAr: b.ingredientNameAr }),
  }
}

/** Today in Dubai, as the date fields want it. */
export const dubaiToday = (offsetDays = 0) =>
  new Date(Date.now() + (4 + offsetDays * 24) * 3_600_000).toISOString().slice(0, 10)

/** "4.5 °C" from tenths of a degree. */
export function useDegrees() {
  const format = useFormat()
  const t = useT('compliance')
  return useCallback((tenthC: number) => t('degrees', { value: format.number(tenthC / 10) }), [format, t])
}

const TONE = { valid: 'good', due_soon: 'warn', expired: 'danger', missing: 'warn' } as const

export function StateBadge({
  item,
}: {
  item: Pick<ComplianceItem, 'state' | 'dismissedReason' | 'daysLeft'>
}) {
  const t = useT('compliance')
  if (item.dismissedReason) return <Badge>{t('state.not_needed')}</Badge>
  return <Badge tone={TONE[item.state]}>{t(`state.${item.state}`)}</Badge>
}

/** The one line that says whether the branch could be inspected today. */
export function ReadinessLine({ readiness }: { readiness: BranchReadiness }) {
  const t = useT('compliance')
  const problems = (
    [
      ['missing', readiness.missing],
      ['expired', readiness.expired],
      ['missedToday', readiness.missedToday],
      ['failedOpen', readiness.failedOpen],
      ['overdueViolations', readiness.overdueViolations],
    ] as const
  ).filter(([, count]) => count > 0)
  const Icon = readiness.ready ? CircleCheck : CircleAlert
  return (
    <div
      role="status"
      className={cx(
        'mb-5 flex items-start gap-3 rounded-card border px-5 py-4',
        readiness.ready ? 'border-brand bg-brand-soft' : 'border-warn bg-warn-soft',
      )}
    >
      <Icon
        className={cx('mt-0.5 size-6 shrink-0', readiness.ready ? 'text-brand' : 'text-warn')}
        aria-hidden
      />
      <p className="font-semibold">
        {readiness.ready ? t('ready.yes') : t('ready.no')}
        {problems.length > 0 && (
          <span className="block font-normal">
            {problems.map(([key, count]) => t(`ready.${key}`, { count })).join(' · ')}
          </span>
        )}
        {readiness.dueSoon > 0 && (
          <span className="block font-normal">{t('ready.dueSoon', { count: readiness.dueSoon })}</span>
        )}
      </p>
    </div>
  )
}

export function FileLinks({ ids }: { ids: string[] }) {
  const t = useT('compliance')
  if (ids.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-2">
      {ids.map((id, i) => (
        <li key={id}>
          <a
            href={fileUrl(id)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-control border border-line px-3 text-sm font-medium hover:bg-sunken"
          >
            <Paperclip className="size-4" aria-hidden />
            {t('files.open', { number: i + 1 })}
          </a>
        </li>
      ))}
    </ul>
  )
}

/** Photos and PDF files of a certificate, a reading or a violation. */
export function FilePicker({
  label,
  value,
  onChange,
  large,
}: {
  label: string
  value: string[]
  onChange: (ids: string[]) => void
  large?: boolean
}) {
  const t = useT('compliance')
  const id = useId()
  const toast = useToast()
  const errorText = useErrorText('compliance')
  const [busy, setBusy] = useState(false)
  const choose = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      onChange([...value, (await uploadFile(file, { origin: 'document' })).id])
    } catch (error) {
      toast('error', errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid gap-2">
      <label
        htmlFor={id}
        className={cx(
          'inline-flex cursor-pointer items-center justify-center gap-2 rounded-control border border-dashed border-line px-4 font-medium hover:bg-sunken focus-within:outline-3 focus-within:outline-brand',
          large ? 'min-h-14 text-lg' : 'min-h-11',
        )}
      >
        <Paperclip className="size-4" aria-hidden />
        {busy ? t('files.uploading') : label}
        <input
          id={id}
          type="file"
          accept="image/*,application/pdf"
          className="sr-only"
          onChange={(e) => {
            void choose(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </label>
      {value.map((fileId, i) => (
        <div key={fileId} className="flex items-center gap-2">
          <a href={fileUrl(fileId)} target="_blank" rel="noreferrer" className="underline">
            {t('files.open', { number: i + 1 })}
          </a>
          <IconButton
            label={t('files.remove', { number: i + 1 })}
            size="sm"
            onClick={() => onChange(value.filter((v) => v !== fileId))}
          >
            <Trash2 className="size-4" aria-hidden />
          </IconButton>
        </div>
      ))}
    </div>
  )
}
