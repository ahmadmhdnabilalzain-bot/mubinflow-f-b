import { ALLERGENS, CONSENT_WORDING, type GuestProfile, guestsApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useAction } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { Button, CheckboxField, ChipGroup, Dialog, TextField, Toggle, useErrorText } from '@/shared/ui'

export function AllergyDialog({ guest, onClose }: { guest: GuestProfile; onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const { lang } = useI18n()
  const [chosen, setChosen] = useState(
    Object.fromEntries((guest.allergies ?? []).map((a) => [a.allergen as string, a.note ?? ''])),
  )
  const [consent, setConsent] = useState(false)
  const save = useAction(guestsApi.setAllergies, { refreshes: [guestsApi.get], onDone: onClose })
  const allergens = Object.keys(chosen)
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('allergies.title', { name: guest.name })}
      description={t('allergies.intro')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            busy={save.isPending}
            onClick={() =>
              save.mutate({
                params: { id: guest.id },
                body: {
                  allergies: allergens.map((a) => ({
                    allergen: a as (typeof ALLERGENS)[number],
                    note: chosen[a] || null,
                  })),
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
        <ChipGroup
          label={t('profile.allergies')}
          value={allergens}
          onChange={(next) => setChosen(Object.fromEntries(next.map((a) => [a, chosen[a] ?? ''])))}
          options={ALLERGENS.map((a) => ({ value: a, label: t(`allergen.${a}`) }))}
        />
        {allergens.map((a) => (
          <TextField
            key={a}
            label={t('allergies.note', { allergen: t(`allergen.${a}`) })}
            value={chosen[a] ?? ''}
            onChange={(e) => setChosen({ ...chosen, [a]: e.target.value })}
          />
        ))}
        {allergens.length > 0 && (
          <div className="rounded-card border border-line p-3">
            <p className="mb-2">{CONSENT_WORDING.allergy[lang]}</p>
            <CheckboxField label={t('allergies.consent')} checked={consent} onChange={setConsent} />
          </div>
        )}
        {save.error && (
          <p className="text-danger" role="alert">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

export function StatusDialog({ guest, onClose }: { guest: GuestProfile; onClose: () => void }) {
  const t = useT('guests')
  const errorText = useErrorText('guests')
  const [vip, setVip] = useState(guest.vip)
  const [blocked, setBlocked] = useState(guest.blockedReason !== null)
  const [reason, setReason] = useState(guest.blockedReason ?? '')
  const save = useAction(guestsApi.setStatus, { refreshes: [guestsApi.get], onDone: onClose })
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('status.title')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button
            variant={blocked ? 'danger' : 'primary'}
            busy={save.isPending}
            disabled={blocked && reason.trim().length < 3}
            onClick={() =>
              save.mutate({ params: { id: guest.id }, body: { vip, blockedReason: blocked ? reason : null } })
            }
          >
            {t('status.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Toggle label={t('status.vip')} hint={t('status.vip_hint')} checked={vip} onChange={setVip} />
        <Toggle label={t('status.block')} checked={blocked} onChange={setBlocked} />
        {blocked && (
          <TextField label={t('status.reason')} value={reason} onChange={(e) => setReason(e.target.value)} />
        )}
        {save.error && (
          <p className="text-danger" role="alert">
            {errorText(save.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}
