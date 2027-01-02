import { type ComplaintSettings, complaintsApi, type Feedback, guestsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, Dialog, SelectField, Stat, TextField, useErrorText } from '@/shared/ui'

/** How many complaints wait, how many are late, what they cost and what guests said afterwards. */
export function ComplaintFigures() {
  const t = useT('guests')
  const format = useFormat()
  const figures = useApi(complaintsApi.figures, { live: ['guests'] })
  if (!figures.data) return null
  const { open, overdue, costFils, answered, putRight } = figures.data
  return (
    <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat label={t('complaint.open')} value={open} />
      <Stat label={t('complaint.overdue')} value={overdue} />
      <Stat label={t('complaint.cost')} value={format.money(costFils)} />
      <Stat
        label={t('complaint.put_right')}
        value={answered === 0 ? '—' : t('complaint.put_right_of', { yes: putRight, all: answered })}
      />
    </div>
  )
}

/** Who has this complaint, by when, what it cost and what the guest said afterwards. */
export function ComplaintLine({ feedback }: { feedback: Feedback }) {
  const t = useT('guests')
  const format = useFormat()
  const [choosing, setChoosing] = useState(false)
  const complaint = feedback.complaint
  if (!complaint) return null
  const cost = (feedback.offerFils ?? 0) + complaint.otherCostFils
  return (
    <div className="grid gap-1 text-sm">
      {!feedback.handledAt && (
        <p className="flex flex-wrap items-center gap-2">
          {complaint.overdue && <Badge tone="warn">{t('complaint.late')}</Badge>}
          <span>
            {complaint.inChargeName
              ? t('complaint.with', { name: complaint.inChargeName })
              : t('complaint.nobody')}
          </span>
          {complaint.dueAt && (
            <span className="text-ink-soft">
              {t('complaint.by', { time: format.dateTime(complaint.dueAt) })}
            </span>
          )}
          <Button variant="quiet" size="sm" className="print:hidden" onClick={() => setChoosing(true)}>
            {t('complaint.choose')}
          </Button>
        </p>
      )}
      {cost > 0 && <p>{t('complaint.cost_of', { amount: format.money(cost) })}</p>}
      {complaint.answer ? (
        <p className="font-medium">
          {t(`complaint.answer_${complaint.answer}`)}
          {complaint.answerComment && <bdi> “{complaint.answerComment}”</bdi>}
        </p>
      ) : (
        complaint.askOk && (
          <p className="text-ink-soft">
            {complaint.askedAt
              ? t('complaint.asked', { time: format.dateTime(complaint.askedAt) })
              : t('complaint.will_ask')}
          </p>
        )
      )}
      {choosing && <Choose feedback={feedback} onClose={() => setChoosing(false)} />}
    </div>
  )
}

function Choose({ feedback, onClose }: { feedback: Feedback; onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const people = useApi(complaintsApi.people)
  const [userId, setUserId] = useState(feedback.complaint?.inChargeId ?? '')
  const [day, setDay] = useState('')
  const [time, setTime] = useState('')
  const save = useAction(complaintsApi.take, {
    refreshes: [guestsApi.feedback, complaintsApi.figures],
    onDone: onClose,
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('complaint.choose')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={save.isPending}
            disabled={!userId}
            onClick={() =>
              save.mutate({
                params: { id: feedback.id },
                body: {
                  userId,
                  ...(day && time ? { dueAt: new Date(`${day}T${time}:00+04:00`).toISOString() } : {}),
                },
              })
            }
          >
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <SelectField
          label={t('complaint.person')}
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          options={[
            { value: '', label: t('complaint.pick') },
            ...(people.data ?? []).map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('complaint.day')}
            type="date"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
          <TextField
            label={t('complaint.time')}
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </div>
        {save.error && (
          <p className="text-danger" role="alert">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

export function ComplaintSettingsDialog({ onClose }: { onClose: () => void }) {
  const current = useApi(complaintsApi.settings)
  return current.data ? <SettingsForm current={current.data} onClose={onClose} /> : null
}

function SettingsForm({ current, onClose }: { current: ComplaintSettings; onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const [values, setValues] = useState(current)
  const save = useAction(complaintsApi.saveSettings, { refreshes: [complaintsApi.settings], onDone: onClose })
  const number = (key: keyof ComplaintSettings) => (
    <TextField
      label={t(`complaint.${key}`)}
      inputMode="numeric"
      dir="ltr"
      value={String(values[key])}
      onChange={(e) => setValues({ ...values, [key]: Number(e.target.value.replace(/\D/g, '')) })}
    />
  )
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('complaint.deadlines')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button busy={save.isPending} onClick={() => save.mutate({ body: values })}>
            {t('common:save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {number('answerHours')}
        {number('askAfterDays')}
        {save.error && (
          <p className="text-danger" role="alert">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
