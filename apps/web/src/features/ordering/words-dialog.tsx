import type { SellableItem } from '@mubinflow/contracts'
import { allGroups, readOrder, settleChoices, type WordsDish } from '@mubinflow/core'
import { Mic } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { Button, ConfirmDialog, Dialog, TextField } from '@/shared/ui'
import { type BasketLine, defaultOptions, newLine } from './basket.ts'
import { allowSpeech, listen, speechAllowed, speechAvailable } from './speech.ts'

/** The usual choices, with what was said taken as taps: in a question with one answer it replaces the usual one. */
function chosenFor(item: SellableItem, said: readonly string[]) {
  return said.reduce((chosen, optionId) => {
    const group = allGroups(item.groups).find((g) => g.options.some((o) => o.id === optionId))
    if (!group) return chosen
    const others =
      group.max === 1 ? chosen.filter((c) => !group.options.some((o) => o.id === c.optionId)) : chosen
    return settleChoices(item.groups, chosen, [...others, { optionId, qty: 1 }])
  }, defaultOptions(item))
}

const dishesOf = (items: readonly SellableItem[]): WordsDish[] =>
  items.map((item) => ({
    id: item.id,
    name: item.name,
    nameAr: item.nameAr,
    options: allGroups(item.groups).flatMap((g) => g.options),
  }))

/** Type or say an order. What was understood is shown first; nothing reaches the sale before "Add". */
export function WordsDialog({
  items,
  onAdd,
  onClose,
}: {
  items: ReadonlyMap<string, SellableItem>
  onAdd: (lines: BasketLine[]) => void
  onClose: () => void
}) {
  const t = useT('ordering')
  const localName = useLocalName()
  const { lang } = useI18n()
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [consent, setConsent] = useState(false)
  const [hearing, setHearing] = useState(false)
  const dishes = useMemo(() => dishesOf([...items.values()]), [items])
  const read = useMemo(() => readOrder(text, dishes), [text, dishes])

  const asked = read.asks.map((ask) => ({ ...ask, key: `${ask.said}:${ask.dishIds.join()}` }))
  const lines = [
    ...read.lines,
    ...asked.flatMap((ask) => {
      const dishId = picked[ask.key]
      return dishId ? [{ dishId, qty: ask.qty, optionIds: [] }] : []
    }),
  ]
  const ready = lines.filter((l) => items.get(l.dishId)?.soldOut === false)
  const dishName = (id: string) => {
    const item = items.get(id)
    return item ? localName(item) : ''
  }
  const optionName = (dishId: string, optionId: string) => {
    const option = allGroups(items.get(dishId)?.groups ?? [])
      .flatMap((g) => g.options)
      .find((o) => o.id === optionId)
    return option ? localName(option) : ''
  }

  const speak = () => {
    if (!speechAllowed()) return setConsent(true)
    setHearing(true)
    listen(
      lang === 'ar' ? 'ar-AE' : 'en-US',
      (heard) => setText((before) => (before ? `${before}, ${heard}` : heard)),
      () => setHearing(false),
    )
  }

  return (
    <>
      <Dialog
        open
        onClose={onClose}
        title={t('words.title')}
        footer={
          <>
            <Button size="lg" variant="secondary" onClick={onClose}>
              {t('common:cancel')}
            </Button>
            <Button
              size="lg"
              disabled={ready.length === 0}
              onClick={() =>
                onAdd(
                  ready.map((line) =>
                    newLine({
                      menuItemId: line.dishId,
                      qty: line.qty * 1_000,
                      options: chosenFor(items.get(line.dishId) as SellableItem, line.optionIds),
                    }),
                  ),
                )
              }
            >
              {t('words.add')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <TextField
                label={t('words.order')}
                hint={t('words.example')}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </div>
            {speechAvailable() && (
              <Button
                size="lg"
                variant="secondary"
                busy={hearing}
                icon={<Mic className="size-5" aria-hidden />}
                onClick={speak}
              >
                {t('words.speak')}
              </Button>
            )}
          </div>
          {read.allergy && (
            <p role="alert" className="font-semibold text-danger">
              {t('words.allergy')}
            </p>
          )}
          {read.lines.length > 0 || asked.length > 0 ? (
            <ul className="grid gap-2" data-testid="understood">
              {lines.map((line, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the same dish can be said twice
                <li key={i} className="border-b border-line pb-2">
                  <span className="font-semibold">
                    {line.qty} × {dishName(line.dishId)}
                  </span>
                  {line.optionIds.length > 0 && (
                    <span className="block text-sm text-ink-soft">
                      {line.optionIds.map((o) => optionName(line.dishId, o)).join(' · ')}
                    </span>
                  )}
                  {items.get(line.dishId)?.soldOut && (
                    <span className="block text-sm text-danger">{t('words.sold_out')}</span>
                  )}
                </li>
              ))}
              {asked.map((ask) => (
                <li key={ask.key} className="grid gap-2">
                  <span>{t('words.which', { said: ask.said, count: ask.qty })}</span>
                  <span className="flex flex-wrap gap-2">
                    {ask.dishIds.slice(0, 8).map((id) => (
                      <Button
                        key={id}
                        size="lg"
                        variant={picked[ask.key] === id ? 'primary' : 'secondary'}
                        aria-pressed={picked[ask.key] === id}
                        onClick={() => setPicked({ ...picked, [ask.key]: id })}
                      >
                        {dishName(id)}
                      </Button>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            text.trim() && <p className="text-ink-soft">{t('words.nothing')}</p>
          )}
          {read.unread.length > 0 && (
            <ul className="grid gap-1 text-warn">
              {read.unread.map((u) => (
                <li key={`${u.dishId}${u.said}`}>
                  {u.dishId
                    ? t('words.unread_after', { said: u.said, dish: dishName(u.dishId) })
                    : t('words.unread', { said: u.said })}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Dialog>
      <ConfirmDialog
        open={consent}
        onClose={() => setConsent(false)}
        title={t('words.consent_title')}
        body={t('words.consent_body')}
        action={t('words.consent_yes')}
        onConfirm={() => {
          allowSpeech()
          setConsent(false)
        }}
      />
    </>
  )
}
