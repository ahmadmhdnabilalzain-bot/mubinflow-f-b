import { catalogApi, type ItemRow } from '@mubinflow/contracts'
import { useState } from 'react'
import { Link } from 'react-router'
import { useAction } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, Dialog, MoneyField, useErrorText, useToast } from '@/shared/ui'
import { PRICE_REFRESHES } from './price-refreshes.ts'
import { NOW, useOnceOnly, useSayReplaced, type When, WhenFields, whenBody } from './when-fields.tsx'

/** A new price for one dish, from the list: tap the price, type, save. */
export function QuickPrice({ item, onClose }: { item: ItemRow; onClose: () => void }) {
  const t = useT('catalog')
  const localName = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('catalog')
  const [price, setPrice] = useState<number | null>(item.priceFils)
  const [when, setWhen] = useState<When>(NOW)
  const sayReplaced = useSayReplaced()
  const { onceOnly, plannedArrived } = useOnceOnly()
  const save = useAction(catalogApi.editItems, {
    refreshes: PRICE_REFRESHES,
    onDone: ({ planned, replaced }) => {
      sayReplaced(replaced)
      if (planned) plannedArrived()
      toast('done', t(planned ? 'several.planned' : 'several.done', { count: 1 }))
      onClose()
    },
  })
  const ready = price !== null && price >= 0 && price !== item.priceFils
  const submit = () => {
    if (!ready) return
    save.mutate({
      body: onceOnly({
        itemIds: [item.id],
        changes: { priceFils: price },
        ...whenBody(when),
        // Somebody else's newer price is not written over.
        ...(when.date ? {} : { expected: { [item.id]: item.priceFils } }),
      }),
    })
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={t('price.title', { name: localName(item) })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button disabled={!ready} busy={save.isPending} onClick={submit}>
            {when.date ? t('price.plan') : t('price.save')}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
        className="grid gap-4"
      >
        <MoneyField label={t('several.price')} value={price} onChange={setPrice} autoFocus />
        <WhenFields value={when} onChange={setWhen} />
        <Link to="/menu/prices" className="justify-self-start font-semibold text-brand underline">
          {t('price.elsewhere')}
        </Link>
        {save.error && (
          <p role="alert" className="text-danger">
            {errorText(save.error)}
          </p>
        )}
        <button type="submit" hidden>
          {t('price.save')}
        </button>
      </form>
    </Dialog>
  )
}
