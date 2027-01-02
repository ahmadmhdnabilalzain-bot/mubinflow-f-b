import { type PrivatePage, privateRequestApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useParams } from 'react-router'
import { useGuestDetails } from '@/entities/guest-visit'
import { GuestShell } from '@/features/reservations/guest-shell'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, EmptyState, Loading, SelectField, TextArea, TextField, useErrorText } from '@/shared/ui'

/** A guest asks for a room or the whole venue; the team answers with a quotation. */
export default function PrivateRequestPage() {
  const t = useT('segments')
  const { lang } = useI18n()
  const { branchId = '' } = useParams()
  const page = useApi(privateRequestApi.page, { params: { branchId } })
  return (
    <GuestShell>
      <h1 className="text-2xl font-semibold">{t('request.title')}</h1>
      {page.error ? (
        <EmptyState title={t('request.closed')} />
      ) : !page.data ? (
        <Loading />
      ) : (
        <>
          <p className="mb-4 text-ink-soft">
            <bdi>{lang === 'ar' ? (page.data.venueAr ?? page.data.venue) : page.data.venue}</bdi>
          </p>
          {page.data.open ? (
            <Ask branchId={branchId} page={page.data} />
          ) : (
            <EmptyState title={t('request.closed')} />
          )}
        </>
      )}
    </GuestShell>
  )
}

function Ask({ branchId, page }: { branchId: string; page: PrivatePage }) {
  const t = useT('segments')
  const { lang } = useI18n()
  const errorText = useErrorText('segments')
  const known = useGuestDetails()
  const [requestKey] = useState(newId)
  const [form, setForm] = useState({
    day: page.today,
    startTime: '19:00',
    guests: '',
    areaId: '',
    name: known?.name ?? '',
    phone: known?.phone ?? '',
    email: '',
    note: '',
  })
  const set = (change: Partial<typeof form>) => setForm({ ...form, ...change })
  const ask = useAction(privateRequestApi.ask)
  if (ask.isSuccess) {
    return (
      <p role="status" className="rounded-card bg-brand-soft p-3 text-lg">
        {t('request.sent')}
      </p>
    )
  }
  const ready =
    form.day && Number(form.guests) >= 2 && form.name.trim() && form.phone.replace(/\D/g, '').length >= 7
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!ready) return
    ask.mutate({
      params: { branchId },
      body: {
        day: form.day,
        startTime: form.startTime,
        guests: Number(form.guests),
        areaId: form.areaId || null,
        name: form.name,
        phone: form.phone,
        email: form.email.trim() || null,
        note: form.note.trim() || null,
        language: lang,
        requestKey,
      },
    })
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label={t('day')}
          type="date"
          min={page.today}
          value={form.day}
          onChange={(e) => set({ day: e.target.value })}
        />
        <TextField
          label={t('request.time')}
          type="time"
          value={form.startTime}
          onChange={(e) => set({ startTime: e.target.value })}
        />
      </div>
      <TextField
        label={t('how_many')}
        inputMode="numeric"
        dir="ltr"
        value={form.guests}
        onChange={(e) => set({ guests: e.target.value.replace(/\D/g, '') })}
      />
      <SelectField
        label={t('request.space')}
        value={form.areaId}
        onChange={(e) => set({ areaId: e.target.value })}
        options={[
          { value: '', label: t('request.whole') },
          ...page.rooms.map((r) => ({ value: r.id, label: lang === 'ar' ? (r.nameAr ?? r.name) : r.name })),
        ]}
      />
      <TextArea
        label={t('request.note')}
        maxLength={1000}
        value={form.note}
        onChange={(e) => set({ note: e.target.value })}
      />
      <TextField
        label={t('request.name')}
        autoComplete="name"
        value={form.name}
        onChange={(e) => set({ name: e.target.value })}
      />
      <TextField
        label={t('request.phone')}
        type="tel"
        dir="ltr"
        autoComplete="tel"
        value={form.phone}
        onChange={(e) => set({ phone: e.target.value })}
      />
      <TextField
        label={t('request.email')}
        type="email"
        dir="ltr"
        autoComplete="email"
        value={form.email}
        onChange={(e) => set({ email: e.target.value })}
      />
      {ask.error && (
        <p role="alert" className="text-danger">
          {errorText(ask.error)}
        </p>
      )}
      <Button type="submit" size="lg" busy={ask.isPending} disabled={!ready}>
        {t('request.send')}
      </Button>
    </form>
  )
}
