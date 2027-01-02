import { type CheckKindKey, complianceApi, type LogInput, type Today } from '@mubinflow/contracts'
import { Check, X } from 'lucide-react'
import { useState } from 'react'
import { useAction } from '@/shared/api'
import { ApiError, uploadFile } from '@/shared/api/client'
import { useT } from '@/shared/i18n'
import { Button, CheckboxField, Dialog, TextField, useErrorText, useToast } from '@/shared/ui'
import { FilePicker, useDegrees, useText } from './common.tsx'
import { SignaturePad } from './signature.tsx'
import { TempPad, toTenths } from './temp-pad.tsx'

/** What is being checked: everything already known when the dialog opens. */
export interface CheckTarget {
  kind: CheckKindKey
  title: string
  planId?: string | undefined
  dueAt?: string | undefined
  equipmentId?: string | undefined
  subject?: string | undefined
  recheckOf?: string | undefined
  followsId?: string | undefined
  stage?: 'start' | 'mid' | 'end' | undefined
  correctsId?: string | undefined
}

const STORAGE = ['chilled', 'frozen', 'hot', 'ambient'] as const
const READS = [complianceApi.today, complianceApi.records, complianceApi.equipment]

export function CheckDialog({
  target,
  today,
  onClose,
}: {
  target: CheckTarget
  today: Pick<Today, 'equipment' | 'limits' | 'kinds' | 'actions' | 'recordPosition'>
  onClose: () => void
}) {
  const t = useT('compliance')
  const text = useText()
  const degrees = useDegrees()
  const toast = useToast()
  const errorText = useErrorText('compliance')
  const [typed, setTyped] = useState('')
  const [equipmentId, setEquipmentId] = useState(target.equipmentId)
  const [subject, setSubject] = useState(target.subject ?? '')
  const [passed, setPassed] = useState<boolean | null>(null)
  const [storage, setStorage] = useState<(typeof STORAGE)[number]>('chilled')
  const [roomTemperature, setRoomTemperature] = useState(false)
  const [minutes, setMinutes] = useState('')
  const [method, setMethod] = useState<'fridge' | 'cold_water' | null>(null)
  const [keptAs, setKeptAs] = useState<'hot' | 'chilled' | null>(null)
  const [freshBatch, setFreshBatch] = useState(false)
  const [action, setAction] = useState('')
  const [note, setNote] = useState('')
  const [reason, setReason] = useState('')
  const [fileIds, setFileIds] = useState<string[]>([])
  const [signature, setSignature] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const save = useAction(complianceApi.record, {
    refreshes: READS,
    onDone: (result) => {
      toast(
        result.result === 'ok' ? 'done' : 'error',
        t(result.result === 'ok' ? 'check.saved' : 'check.saved_failed'),
      )
      onClose()
    },
  })

  const { kind } = target
  const delivery = kind === 'delivery'
  const reads = today.kinds[kind]?.reads ?? 'temperature'
  const timer = reads === 'timer'
  const starting = timer && !target.followsId
  const temperature = !timer && reads !== 'pass' && !(delivery && storage === 'ambient')
  // The server refuses to cool reheated food. Only a newly cooked batch may go on.
  const recool = save.error instanceof ApiError && save.error.code === 'never_recool'
  const needsUnit = (kind === 'fridge' || kind === 'freezer') && !target.equipmentId
  const units = today.equipment.filter((e) => e.kind === kind)
  const limits = today.limits[kind] ?? {}
  // The server judges. It asks what was done when the reading is outside the limit.
  const outside = save.error instanceof ApiError && save.error.code === 'corrective_action_needed'
  const [asked, setAsked] = useState(false)
  const showActions = outside || asked

  const submit = async () => {
    let signatureId: string | null = null
    if (signature) {
      setUploading(true)
      try {
        signatureId = (await uploadFile(signature, { origin: 'document' })).id
      } catch (error) {
        toast('error', errorText(error))
        return
      } finally {
        setUploading(false)
      }
    }
    const body: LogInput = {
      ...(today.recordPosition ? { position: await whereAmI() } : {}),
      kind,
      planId: target.planId,
      dueAt: target.dueAt,
      equipmentId,
      subject,
      recheckOf: target.recheckOf,
      followsId: target.followsId,
      stage: target.stage,
      correctsId: target.correctsId,
      correctionReason: reason,
      tempTenthC: temperature ? toTenths(typed) : null,
      passed: temperature || starting ? null : passed,
      storage: delivery ? storage : keptAs,
      method,
      freshBatch,
      minutes: kind === 'reheating' && minutes ? Number(minutes) : null,
      roomTemperature,
      correctiveAction: action,
      note,
      fileIds,
      signatureId,
      deviceName: navigator.userAgent.includes('Mobile') ? t('device.phone') : t('device.screen'),
      deviceAt: new Date().toISOString(),
    }
    save.mutate(
      { body },
      {
        onError: (error) => {
          if (error.code === 'corrective_action_needed') setAsked(true)
        },
      },
    )
  }

  const ready =
    (starting
      ? !!subject.trim() && (kind === 'holding' ? keptAs !== null : method !== null)
      : temperature
        ? toTenths(typed) !== null && (kind !== 'dispatch' || keptAs !== null)
        : passed !== null) &&
    (!needsUnit || !!equipmentId) &&
    (!showActions || !!action.trim()) &&
    (!target.correctsId || !!reason.trim())

  return (
    <Dialog
      open
      onClose={onClose}
      title={target.title}
      footer={
        <Button size="lg" busy={save.isPending || uploading} disabled={!ready} onClick={() => void submit()}>
          {showActions ? t('check.save_with_action') : t('check.save')}
        </Button>
      }
    >
      <div className="grid gap-5">
        {needsUnit && (
          <Choices
            label={t('check.which_unit')}
            options={units.map((u) => ({ value: u.id, label: u.name }))}
            value={equipmentId}
            onChange={setEquipmentId}
          />
        )}
        {needsUnit && units.length === 0 && <p>{t('check.no_units')}</p>}
        {!target.equipmentId && !needsUnit && !target.planId && !target.followsId && (
          <TextField
            label={t(
              `check.subject.${delivery ? 'delivery' : kind === 'staff_health' ? 'person' : kind === 'cleaning' ? 'task' : 'food'}`,
            )}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
          />
        )}
        {delivery && (
          <Choices
            label={t('check.storage')}
            options={STORAGE.map((s) => ({ value: s, label: t(`storage.${s}`) }))}
            value={storage}
            onChange={(v) => setStorage(v as (typeof STORAGE)[number])}
          />
        )}
        {((starting && kind === 'holding') || kind === 'dispatch') && (
          <Choices
            label={t('timer.kept')}
            options={[
              { value: 'hot', label: t('storage.hot') },
              { value: 'chilled', label: t('storage.chilled') },
            ]}
            value={keptAs ?? undefined}
            onChange={(v) => setKeptAs(v as 'hot' | 'chilled')}
          />
        )}
        {starting && kind === 'thawing' && (
          <Choices
            label={t('timer.method')}
            options={[
              { value: 'fridge', label: t('timer.in_fridge') },
              { value: 'cold_water', label: t('timer.in_water') },
            ]}
            value={method ?? undefined}
            onChange={(v) => setMethod(v as 'fridge' | 'cold_water')}
          />
        )}
        {starting ? null : temperature ? (
          <>
            {(limits.minTenthC !== undefined || limits.maxTenthC !== undefined) && !delivery && (
              <p className="text-lg">
                {limits.maxTenthC !== undefined && t('check.max', { value: degrees(limits.maxTenthC) })}
                {limits.minTenthC !== undefined && t('check.min', { value: degrees(limits.minTenthC) })}
              </p>
            )}
            {reads === 'cooling' && target.stage && target.stage !== 'start' && (
              <p className="text-lg">{t(`cooling.target.${target.stage}`)}</p>
            )}
            <TempPad value={typed} onChange={setTyped} />
          </>
        ) : (
          <fieldset className="grid grid-cols-2 gap-3">
            <legend className="mb-2 text-lg font-medium">{t(`check.question.${kind}`)}</legend>
            <Button
              size="lg"
              variant={passed === true ? 'primary' : 'secondary'}
              aria-pressed={passed === true}
              icon={<Check className="size-6" aria-hidden />}
              onClick={() => setPassed(true)}
            >
              {timer ? t(`timer.used.${kind}`) : t('check.yes')}
            </Button>
            <Button
              size="lg"
              variant={passed === false ? 'primary' : 'secondary'}
              aria-pressed={passed === false}
              icon={<X className="size-6" aria-hidden />}
              onClick={() => setPassed(false)}
            >
              {timer ? t('timer.thrown') : t('check.no')}
            </Button>
          </fieldset>
        )}
        {kind === 'cooling' && !target.followsId && (
          <Choices
            label={t('cooling.started_at')}
            options={[
              { value: 'hot', label: t('cooling.from_cooked') },
              { value: 'room', label: t('cooling.from_room') },
            ]}
            value={roomTemperature ? 'room' : 'hot'}
            onChange={(v) => setRoomTemperature(v === 'room')}
          />
        )}
        {recool && (
          <CheckboxField label={t('timer.fresh_batch')} checked={freshBatch} onChange={setFreshBatch} />
        )}
        {kind === 'reheating' && (
          <TextField
            label={t('check.minutes')}
            inputMode="numeric"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value.replace(/\D/g, ''))}
          />
        )}
        {showActions && (
          <div role="alert" className="grid gap-3 rounded-card border border-warn bg-warn-soft p-4">
            <p className="text-lg font-semibold">{t('check.outside')}</p>
            <Choices
              label={t('check.what_did_you_do')}
              options={(today.actions[kind] ?? []).map((a) => ({ value: text(a), label: text(a) }))}
              value={action}
              onChange={setAction}
            />
            <TextField
              label={t('check.other_action')}
              value={action}
              onChange={(e) => setAction(e.target.value)}
            />
          </div>
        )}
        {target.correctsId && (
          <TextField
            label={t('check.correction_reason')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
        <TextField label={t('check.note')} value={note} onChange={(e) => setNote(e.target.value)} />
        <FilePicker label={t('files.photo')} value={fileIds} onChange={setFileIds} large />
        {kind === 'cleaning' && <SignaturePad onChange={setSignature} />}
        {save.error && !outside && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

/** One of a few, as big buttons. */
function Choices({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: { value: string; label: string }[]
  value: string | undefined
  onChange: (value: string) => void
}) {
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="mb-2 font-medium">{label}</legend>
      {options.map((o) => (
        <Button
          key={o.value}
          size="lg"
          variant={value === o.value ? 'primary' : 'secondary'}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </Button>
      ))}
    </fieldset>
  )
}

/** The tablet's position, when the person allows it. A check is never held up for it. */
const whereAmI = () =>
  new Promise<LogInput['position']>((resolve) => {
    if (!navigator.geolocation) return resolve(null)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({ lat: coords.latitude, lng: coords.longitude, accuracyM: Math.round(coords.accuracy) }),
      () => resolve(null),
      { timeout: 5_000, maximumAge: 300_000 },
    )
  })
