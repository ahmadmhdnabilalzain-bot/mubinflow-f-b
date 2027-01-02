import { identityApi } from '@mubinflow/contracts'
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, IconButton, TextField, useErrorText } from '@/shared/ui'
import { useNfcCard } from './use-card.ts'

/** The cards and wristbands a person signs in with on a till. */
export function PersonCards({ userId }: { userId: string }) {
  const t = useT('identity')
  const errorText = useErrorText('identity')
  const cards = useApi(identityApi.listCards, { params: { id: userId } })
  const [code, setCode] = useState('')
  const add = useAction(identityApi.addCard, {
    refreshes: [identityApi.listCards],
    onDone: () => setCode(''),
  })
  const remove = useAction(identityApi.removeCard, { refreshes: [identityApi.listCards] })
  const give = (value: string) => {
    if (value.trim().length < 4 || add.isPending) return
    const label = t('cards.label', { number: (cards.data?.length ?? 0) + 1 })
    add.mutate({ params: { id: userId }, body: { code: value, label } })
  }
  const nfc = useNfcCard(give)
  const error = add.error ?? remove.error
  return (
    <fieldset className="grid gap-2 rounded-card border border-line p-3">
      <legend className="px-1 font-medium">{t('cards.title')}</legend>
      <p className="text-ink-soft">{t('cards.intro')}</p>
      {error && (
        <p role="alert" className="text-danger">
          {errorText(error)}
        </p>
      )}
      {cards.data?.map((card) => (
        <div key={card.id} className="flex items-center justify-between gap-2">
          <span>{card.label}</span>
          <IconButton
            label={t('cards.remove', { name: card.label })}
            onClick={() => remove.mutate({ params: { id: card.id } })}
          >
            <Trash2 className="size-4.5" aria-hidden />
          </IconButton>
        </div>
      ))}
      <TextField
        label={t('cards.new')}
        type="password"
        autoComplete="off"
        dir="ltr"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        // A reader ends with Enter, which must not save and close the person.
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          give(code)
        }}
      />
      {nfc.supported && (
        <Button variant="secondary" className="justify-self-start" onClick={() => void nfc.start()}>
          {t(nfc.waiting ? 'device.hold_card' : 'device.read_card')}
        </Button>
      )}
    </fieldset>
  )
}
