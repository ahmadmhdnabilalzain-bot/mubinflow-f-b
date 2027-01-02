import {
  RETURN_OUTCOMES,
  RETURN_PROBLEMS,
  RETURN_SOURCES,
  type ReturnOutcome,
  type ReturnProblem,
  type ReturnSource,
  returnsApi,
} from '@mubinflow/contracts'
import { Camera } from 'lucide-react'
import { useState } from 'react'
import { useAction } from '@/shared/api'
import { uploadFile } from '@/shared/api/client.ts'
import { useT } from '@/shared/i18n'
import { useSending } from '@/shared/lib/sending-key.ts'
import { Button, TextArea, useToast } from '@/shared/ui'
import { Chip, Stepper } from './choice-chip.tsx'
import { useOrderAction } from './order-action.ts'

function Choice<T extends string>({
  legend,
  options,
  value,
  label,
  onChange,
}: {
  legend: string
  options: readonly T[]
  value: T | null
  label: (option: T) => string
  onChange: (option: T) => void
}) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <Chip key={option} on={value === option} onClick={() => onChange(option)}>
            {label(option)}
          </Chip>
        ))}
      </div>
    </fieldset>
  )
}

/** A sent dish came back: what was wrong, and what is done about it. */
export function ReturnForm({
  lineId,
  portions,
  onDone,
}: {
  lineId: string
  /** How many whole portions the line has. 1 for anything sold by weight. */
  portions: number
  onDone: () => void
}) {
  const t = useT('ordering')
  const toast = useToast()
  const action = useOrderAction(onDone)
  const sending = useSending()
  const record = useAction(returnsApi.record, {
    ...action,
    refreshes: [...action.refreshes, returnsApi.mine],
    onDone: () => {
      sending.done()
      toast('done', t('back.done'))
      onDone()
    },
  })
  const [problem, setProblem] = useState<ReturnProblem | null>(null)
  const [source, setSource] = useState<ReturnSource>('unknown')
  const [outcome, setOutcome] = useState<ReturnOutcome | null>(null)
  const [note, setNote] = useState('')
  const [qty, setQty] = useState(portions)
  const [photo, setPhoto] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)

  const takePhoto = async (file: File | undefined) => {
    if (!file) return
    setUploading(true)
    try {
      setPhoto((await uploadFile(file)).id)
    } catch (error) {
      action.onError(error)
    } finally {
      setUploading(false)
    }
  }
  const save = () => {
    if (!problem || !outcome) return
    const takenOff = outcome === 'removed' || outcome === 'swapped'
    const body = {
      problem,
      source,
      outcome,
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(photo ? { photoFileId: photo } : {}),
      ...(takenOff ? { reason: t('back.reason', { what: t(`back.problem.${problem}`) }) } : {}),
      ...(qty < portions ? { qty: qty * 1000 } : {}),
    }
    record.mutate(
      { params: { id: lineId }, body, requestKey: sending.key({ lineId, ...body }) },
      { onError: action.onError },
    )
  }
  return (
    <div className="grid gap-5" data-testid="came-back">
      {portions > 1 && (
        <Stepper
          value={qty}
          onChange={setQty}
          max={portions}
          label={t('back.how_many')}
          less={t('sheet.less')}
          more={t('sheet.more')}
        />
      )}
      <Choice
        legend={t('back.what')}
        options={RETURN_PROBLEMS}
        value={problem}
        label={(p) => t(`back.problem.${p}`)}
        onChange={setProblem}
      />
      {(problem === 'foreign_object' || problem === 'allergy') && (
        <p role="status" className="font-semibold text-danger">
          {t('back.incident')}
        </p>
      )}
      <Choice
        legend={t('back.where')}
        options={RETURN_SOURCES}
        value={source}
        label={(s) => t(`back.source.${s}`)}
        onChange={setSource}
      />
      <Choice
        legend={t('back.done_what')}
        options={RETURN_OUTCOMES}
        value={outcome}
        label={(o) => t(`back.outcome.${o}`)}
        onChange={setOutcome}
      />
      {outcome === 'swapped' && <p className="text-sm text-ink-soft">{t('back.swap_hint')}</p>}
      <TextArea
        label={t('back.note')}
        value={note}
        maxLength={500}
        onChange={(e) => setNote(e.target.value)}
      />
      <label className="flex min-h-14 cursor-pointer items-center gap-2 font-semibold">
        <Camera className="size-6" aria-hidden />
        {t(photo ? 'back.photo_added' : 'back.photo')}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={(e) => takePhoto(e.target.files?.[0])}
        />
      </label>
      <Button size="lg" disabled={!problem || !outcome || uploading} busy={record.isPending} onClick={save}>
        {t('back.save')}
      </Button>
    </div>
  )
}
