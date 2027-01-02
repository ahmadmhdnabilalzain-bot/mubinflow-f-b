import { peopleApi } from '@mubinflow/contracts'
import { type FormEvent, useState } from 'react'
import { useParams } from 'react-router'
import { GuestPage } from '@/features/guests/guest-chrome'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, CheckboxField, QueryView, TextArea, TextField, useErrorText } from '@/shared/ui'

export default function JobPage() {
  const t = useT('people')
  const { lang } = useI18n()
  const errorText = useErrorText('people')
  const { id = '' } = useParams()
  const job = useApi(peopleApi.jobPage, { params: { id } })
  const apply = useAction(peopleApi.apply)
  const [form, setForm] = useState({ name: '', phone: '', email: '', note: '', website: '' })
  const [agreed, setAgreed] = useState(false)
  const set = (part: Partial<typeof form>) => setForm({ ...form, ...part })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!agreed) return
    apply.mutate({
      params: { id },
      body: {
        name: form.name,
        phone: form.phone,
        ...(form.email ? { email: form.email } : {}),
        ...(form.note ? { note: form.note } : {}),
        website: form.website,
        agreed: true,
      },
    })
  }
  return (
    <GuestPage>
      <QueryView query={job}>
        {(place) => (
          <div className="grid gap-4">
            <div className="text-center">
              <p className="text-ink-soft">
                {place.company} · {lang === 'ar' && place.branchAr ? place.branchAr : place.branch}
              </p>
              <h1 className="text-2xl font-semibold">{place.title}</h1>
              <p dir="auto" className="whitespace-pre-line">
                {place.about}
              </p>
            </div>
            {apply.data ? (
              <p role="status" className="text-center text-lg font-semibold">
                {t('apply.sent')}
              </p>
            ) : (
              <form onSubmit={submit} className="grid gap-4">
                <TextField
                  label={t('apply.name')}
                  required
                  autoComplete="name"
                  value={form.name}
                  onChange={(e) => set({ name: e.target.value })}
                />
                <TextField
                  label={t('apply.phone')}
                  required
                  dir="ltr"
                  inputMode="tel"
                  autoComplete="tel"
                  value={form.phone}
                  onChange={(e) => set({ phone: e.target.value })}
                />
                <TextField
                  label={t('apply.email')}
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  value={form.email}
                  onChange={(e) => set({ email: e.target.value })}
                />
                <TextArea
                  label={t('apply.note')}
                  rows={4}
                  maxLength={1000}
                  value={form.note}
                  onChange={(e) => set({ note: e.target.value })}
                />
                <input
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden
                  className="hidden"
                  value={form.website}
                  onChange={(e) => set({ website: e.target.value })}
                />
                <CheckboxField
                  label={t('apply.agree', { days: place.keepDays })}
                  checked={agreed}
                  onChange={setAgreed}
                />
                {apply.error && (
                  <p role="alert" className="text-danger">
                    {errorText(apply.error)}
                  </p>
                )}
                <Button type="submit" size="lg" busy={apply.isPending} disabled={!agreed}>
                  {t('apply.send')}
                </Button>
              </form>
            )}
          </div>
        )}
      </QueryView>
    </GuestPage>
  )
}
