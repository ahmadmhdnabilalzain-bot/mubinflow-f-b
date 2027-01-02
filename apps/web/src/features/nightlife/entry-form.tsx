import { type NightEvent, nightlifeApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, CheckboxField, Dialog, SelectField, TextField, useErrorText, useToast } from '@/shared/ui'

const digits = (v: string) => v.replace(/\D/g, '')

/** Puts somebody on a night's list, or sells them a ticket. Used at the door and on the night's page. */
export function EntryForm({ event, onClose }: { event: NightEvent; onClose: () => void }) {
  const t = useT('nightlife')
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const promoters = useApi(nightlifeApi.promoters)
  const [form, setForm] = useState({
    kind: 'guest' as 'guest' | 'ticket',
    name: '',
    phone: '',
    plus: '0',
    promoterId: '',
    cutoff: '',
    note: '',
    paysCover: false,
  })
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }))
  const add = useAction(nightlifeApi.addEntry, {
    refreshes: [nightlifeApi.entries, nightlifeApi.doorBoard],
    once: true,
    onDone: () => {
      toast('done', t('entry.added'))
      onClose()
    },
  })
  // A time after midnight still belongs to the night: "01:00" is the morning after.
  const cutoffAt = () => {
    if (!form.cutoff) return null
    const day = new Date(`${event.date}T00:00:00Z`)
    if (form.cutoff < '12:00') day.setUTCDate(day.getUTCDate() + 1)
    return `${day.toISOString().slice(0, 10)}T${form.cutoff}:00+04:00`
  }
  const submit = () =>
    add.mutate(
      {
        params: { id: event.id },
        body: {
          kind: form.kind,
          name: form.name,
          phone: form.phone,
          plusOnes: Number(form.plus || 0),
          promoterId: form.promoterId || null,
          cutoffAt: cutoffAt(),
          note: form.note,
          paysCover: form.paysCover,
        },
      },
      { onError: (e) => toast('error', errorText(e)) },
    )
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('door.add_guest')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button busy={add.isPending} disabled={!form.name.trim()} onClick={submit}>
            {t('door.add_guest')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        {event.ticketed && (
          <SelectField
            label={t('entry.kind')}
            value={form.kind}
            onChange={(e) => set({ kind: e.target.value as 'guest' | 'ticket' })}
            options={[
              { value: 'guest', label: t('entry.guest') },
              { value: 'ticket', label: t('entry.ticket') },
            ]}
          />
        )}
        <TextField
          label={t('entry.name')}
          value={form.name}
          onChange={(e) => set({ name: e.target.value })}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t('entry.phone')}
            value={form.phone}
            dir="ltr"
            inputMode="tel"
            onChange={(e) => set({ phone: e.target.value })}
          />
          <TextField
            label={t('entry.plus')}
            value={form.plus}
            dir="ltr"
            inputMode="numeric"
            onChange={(e) => set({ plus: digits(e.target.value) })}
          />
        </div>
        <SelectField
          label={t('entry.promoter')}
          value={form.promoterId}
          onChange={(e) => set({ promoterId: e.target.value })}
          options={[
            { value: '', label: t('entry.nobody') },
            ...(promoters.data ?? []).filter((p) => p.active).map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
        {form.kind === 'guest' && (
          <>
            <TextField
              label={t('entry.cutoff')}
              type="time"
              value={form.cutoff}
              onChange={(e) => set({ cutoff: e.target.value })}
            />
            <CheckboxField
              label={t('entry.pays')}
              checked={form.paysCover}
              onChange={(paysCover) => set({ paysCover })}
            />
          </>
        )}
        <TextField
          label={t('entry.note')}
          value={form.note}
          onChange={(e) => set({ note: e.target.value })}
        />
      </div>
    </Dialog>
  )
}
