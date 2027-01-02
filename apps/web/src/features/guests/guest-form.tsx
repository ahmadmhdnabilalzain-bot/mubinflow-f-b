import { COMMON_AVOIDS, GuestInput, type GuestProfile, guestsApi } from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useAction } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useZodForm } from '@/shared/lib/form'
import {
  Button,
  ChipGroup,
  Dialog,
  SelectField,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v)

/** Add or change a guest. Name and phone are enough; the rest can wait. */
export function GuestForm({
  guest,
  start,
  onClose,
  onSaved,
}: {
  guest: GuestProfile | null
  /** What was typed in the search box, to save typing it again. */
  start?: { name?: string; phone?: string }
  onClose: () => void
  onSaved?: (saved: { id: string; regularNumber: string }) => void
}) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const toast = useToast()
  const { lang, lookup } = useI18n()
  const [more, setMore] = useState(guest !== null)
  const [phoneCount, setPhoneCount] = useState(Math.max(1, guest?.phones.length ?? 1))
  const [tags, setTags] = useState(guest?.tags.join(', ') ?? '')
  const [birthday, setBirthday] = useState({
    day: guest?.birthday?.day.toString() ?? '',
    month: guest?.birthday?.month.toString() ?? '',
    year: guest?.birthday?.year?.toString() ?? '',
  })
  const [other, setOther] = useState('')
  const form = useZodForm(GuestInput, 'guests', {
    name: guest?.name ?? start?.name ?? '',
    phones: guest?.phones.length ? guest.phones : [start?.phone ?? ''],
    language: guest?.language ?? lang,
    email: guest?.email ?? null,
    companyName: guest?.companyName ?? null,
    trn: guest?.trn ?? null,
    note: guest?.note ?? null,
    avoids: guest?.avoids ?? [],
  })
  const done = (saved: { id: string; regularNumber: string }) => {
    toast('done', t('find.saved', { number: saved.regularNumber }))
    onSaved?.(saved)
    onClose()
  }
  const refreshes = [guestsApi.list, guestsApi.get, guestsApi.lookup]
  const create = useAction(guestsApi.create, { refreshes, onDone: done })
  const update = useAction(guestsApi.update, {
    refreshes,
    onDone: () => guest && done({ id: guest.id, regularNumber: guest.regularNumber }),
  })
  const error = create.error ?? update.error
  const avoids = form.watch('avoids') ?? []
  const save = (event: React.FormEvent) => {
    event.preventDefault()
    // Empty boxes mean "not given", and the schema is then asked about what is left.
    const values = form.getValues()
    form.setValue(
      'phones',
      (values.phones ?? []).filter((p) => p.trim() !== ''),
    )
    for (const key of ['email', 'companyName', 'trn', 'note'] as const)
      form.setValue(key, blank(values[key]) as null)
    form.setValue(
      'birthday',
      birthday.day && birthday.month
        ? { day: Number(birthday.day), month: Number(birthday.month), year: Number(birthday.year) || null }
        : null,
    )
    form.setValue(
      'tags',
      tags
        .split(/[,،]/)
        .map((s) => s.trim())
        .filter(Boolean),
    )
    void form.handleSubmit((body) =>
      guest ? update.mutate({ params: { id: guest.id }, body }) : create.mutate({ body }),
    )()
  }
  const errors = form.formState.errors
  const wishes = [...new Set<string>([...COMMON_AVOIDS, ...avoids])]
  return (
    <Dialog
      open
      kind="panel"
      onClose={onClose}
      title={guest ? t('form.edit') : t('form.add')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button type="submit" form="guest-form" busy={create.isPending || update.isPending}>
            {guest ? t('common:save') : t('form.add')}
          </Button>
        </>
      }
    >
      <form id="guest-form" onSubmit={save} noValidate className="grid gap-4">
        <TextField label={t('form.name')} autoFocus error={errors.name?.message} {...form.register('name')} />
        {Array.from({ length: phoneCount }, (_, i) => (
          <TextField
            // biome-ignore lint/suspicious/noArrayIndexKey: phone boxes are only ever added at the end
            key={i}
            label={i === 0 ? t('form.phone') : t('form.another_phone')}
            hint={i === 0 ? t('form.phone_hint') : undefined}
            error={errors.phones?.[i]?.message}
            type="tel"
            dir="ltr"
            {...form.register(`phones.${i}`)}
          />
        ))}
        {!more ? (
          <Button
            variant="secondary"
            onClick={() => setMore(true)}
            icon={<Plus className="size-4" aria-hidden />}
          >
            {t('details.title')}
          </Button>
        ) : (
          <>
            {phoneCount < 5 && (
              <Button variant="quiet" onClick={() => setPhoneCount((n) => n + 1)}>
                {t('form.add_phone')}
              </Button>
            )}
            <ChipGroup
              label={t('form.avoids')}
              value={avoids}
              onChange={(next) => form.setValue('avoids', next as typeof avoids)}
              options={wishes.map((tag) => ({ value: tag, label: lookup('guests', `avoid.${tag}`) ?? tag }))}
            />
            <div className="flex items-end gap-2">
              <TextField
                className="flex-1"
                label={t('form.other_avoid')}
                hint={t('form.other_avoid_hint')}
                dir="ltr"
                value={other}
                onChange={(e) => setOther(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'))}
              />
              <Button
                variant="secondary"
                disabled={other.length < 2}
                onClick={() => {
                  form.setValue('avoids', [...new Set([...avoids, other as (typeof avoids)[number]])])
                  setOther('')
                }}
              >
                {t('common:add')}
              </Button>
            </div>
            <TextArea
              label={t('form.note')}
              hint={t('form.note_hint')}
              {...form.register('note')}
              error={errors.note?.message}
            />
            <TextField
              label={t('form.tags')}
              hint={t('form.tags_hint')}
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              error={errors.tags?.message}
            />
            <SelectField
              label={t('form.language')}
              options={[
                { value: 'en', label: 'English' },
                { value: 'ar', label: 'العربية' },
              ]}
              {...form.register('language')}
            />
            <div className="grid grid-cols-3 gap-3">
              {(['day', 'month', 'year'] as const).map((part) => (
                <TextField
                  key={part}
                  label={t(`form.birthday_${part}`)}
                  inputMode="numeric"
                  dir="ltr"
                  value={birthday[part]}
                  onChange={(e) => setBirthday((b) => ({ ...b, [part]: e.target.value.replace(/\D/g, '') }))}
                />
              ))}
            </div>
            <TextField
              label={t('form.email')}
              type="email"
              dir="ltr"
              error={errors.email?.message}
              {...form.register('email')}
            />
            <TextField label={t('form.company')} {...form.register('companyName')} />
            <TextField
              label={t('form.trn')}
              dir="ltr"
              error={errors.trn?.message}
              {...form.register('trn')}
            />
          </>
        )}
        {error && (
          <p className="text-danger" role="alert">
            {errorText(error)}
          </p>
        )}
      </form>
    </Dialog>
  )
}
