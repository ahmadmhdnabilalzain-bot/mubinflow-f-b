import { ALLERGENS, type Child, CONSENT_WORDING, familyApi, guestsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { Cake } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import {
  Badge,
  Button,
  Card,
  CheckboxField,
  ChipGroup,
  ConfirmDialog,
  Dialog,
  SelectField,
  TextField,
  useErrorText,
} from '@/shared/ui'

/** A birthday this close is worth a candle. */
const SOON_DAYS = 14

/** The children as whoever serves the family needs them: name, age, what they may not eat, a birthday coming. */
export function Family({ kids }: { kids: Child[] }) {
  const t = useT('guests')
  if (kids.length === 0) return null
  return (
    <ul className="grid gap-1">
      {kids.map((child) => (
        <li key={child.id} className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium">
            <bdi>{child.name}</bdi> · {t('family.age', { count: child.age })}
          </span>
          {child.allergies.map((a) => (
            <Badge key={a} tone="danger">
              {t(`allergen.${a}`)}
            </Badge>
          ))}
          {child.birthdayIn !== null && child.birthdayIn <= SOON_DAYS && (
            <Badge tone="info">
              <Cake className="size-3.5" aria-hidden />{' '}
              {child.birthdayIn === 0
                ? t('family.birthday_today')
                : t('family.birthday_in', { count: child.birthdayIn })}
            </Badge>
          )}
        </li>
      ))}
    </ul>
  )
}

export function FamilyCard({ guestId }: { guestId: string }) {
  const t = useT('guests')
  const { can } = useSession()
  const list = useApi(familyApi.children, { params: { id: guestId }, live: ['guests'] })
  const [editing, setEditing] = useState<Child | 'new' | null>(null)
  const [removing, setRemoving] = useState(false)
  const withdraw = useAction(familyApi.withdraw, {
    refreshes: [familyApi.children, guestsApi.get],
    onDone: () => setRemoving(false),
  })
  const children = list.data ?? []
  return (
    <Card title={t('family.title')}>
      <div className="grid gap-3">
        {children.length === 0 ? (
          <p className="text-ink-soft">{t('family.none')}</p>
        ) : (
          <ul className="grid gap-2">
            {children.map((child) => (
              <li key={child.id} className="flex flex-wrap items-center justify-between gap-2">
                <Family kids={[child]} />
                {can('guests.health') && (
                  <Button
                    variant="quiet"
                    size="sm"
                    className="print:hidden"
                    onClick={() => setEditing(child)}
                  >
                    {t('family.change', { name: child.name })}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {can('guests.health') && (
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button variant="secondary" onClick={() => setEditing('new')}>
              {t('family.add')}
            </Button>
            {children.length > 0 && (
              <Button variant="quiet" onClick={() => setRemoving(true)}>
                {t('family.withdraw')}
              </Button>
            )}
          </div>
        )}
      </div>
      {editing && (
        <ChildForm
          guestId={guestId}
          child={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={removing}
        onClose={() => setRemoving(false)}
        title={t('family.withdraw')}
        body={t('family.withdraw_body')}
        action={t('family.withdraw_do')}
        busy={withdraw.isPending}
        onConfirm={() => withdraw.mutate({ params: { id: guestId } })}
      />
    </Card>
  )
}

function ChildForm({
  guestId,
  child,
  onClose,
}: {
  guestId: string
  child: Child | null
  onClose: () => void
}) {
  const t = useT('guests')
  const { lang } = useI18n()
  const errorText = useErrorText('guests')
  const [id] = useState(() => child?.id ?? newId(Date.now()))
  const [name, setName] = useState(child?.name ?? '')
  const [month, setMonth] = useState(child ? String(child.birthMonth) : '')
  const [year, setYear] = useState(child ? String(child.birthYear) : '')
  const [day, setDay] = useState(child?.birthDay ? String(child.birthDay) : '')
  const [allergies, setAllergies] = useState<string[]>(child?.allergies ?? [])
  const [consent, setConsent] = useState(false)
  const refreshes = [familyApi.children, guestsApi.get]
  const save = useAction(familyApi.save, { refreshes, onDone: onClose })
  const remove = useAction(familyApi.remove, { refreshes, onDone: onClose })
  const monthName = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-AE', {
    month: 'long',
    timeZone: 'UTC',
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title={child ? t('family.change', { name: child.name }) : t('family.add')}
      footer={
        <>
          {child && (
            <Button
              variant="quiet"
              busy={remove.isPending}
              onClick={() => remove.mutate({ params: { id: guestId, childId: id } })}
            >
              {t('family.remove')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={save.isPending}
            disabled={!name.trim() || !month || year.length !== 4}
            onClick={() =>
              save.mutate({
                params: { id: guestId, childId: id },
                body: {
                  name,
                  birthMonth: Number(month),
                  birthYear: Number(year),
                  birthDay: day ? Number(day) : null,
                  allergies: allergies as (typeof ALLERGENS)[number][],
                  consent,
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
        <TextField label={t('family.name')} value={name} onChange={(e) => setName(e.target.value)} />
        <div className="grid grid-cols-3 gap-3">
          <SelectField
            label={t('family.month')}
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            options={[
              { value: '', label: '—' },
              ...Array.from({ length: 12 }, (_, i) => ({
                value: String(i + 1),
                label: monthName.format(Date.UTC(2026, i, 1)),
              })),
            ]}
          />
          <TextField
            label={t('family.year')}
            inputMode="numeric"
            dir="ltr"
            value={year}
            onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
          />
          <TextField
            label={t('family.day')}
            inputMode="numeric"
            dir="ltr"
            value={day}
            onChange={(e) => setDay(e.target.value.replace(/\D/g, '').slice(0, 2))}
          />
        </div>
        <ChipGroup
          label={t('family.allergies')}
          value={allergies}
          onChange={setAllergies}
          options={ALLERGENS.map((a) => ({ value: a, label: t(`allergen.${a}`) }))}
        />
        <p className="text-sm text-ink-soft">{CONSENT_WORDING.family[lang]}</p>
        <CheckboxField label={t('family.agrees')} checked={consent} onChange={setConsent} />
        {(save.error || remove.error) && (
          <p className="text-danger" role="alert">
            {errorText(save.error ?? remove.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
