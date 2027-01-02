import type { Allergen } from '@mubinflow/contracts'
import { useState } from 'react'
import { useFoodWords } from '@/entities/order'
import { useLocalName, useT } from '@/shared/i18n'
import { Button, Dialog } from '@/shared/ui'

/** A dish the server stopped on: by its place in what was just added, or by its line on the order. */
export interface AllergyHit {
  index?: number
  lineId?: string
  name: string
  nameAr: string | null
  allergens: Allergen[]
}

export const allergyHits = (error: unknown): AllergyHit[] | null => {
  const e = error as { code?: string; details?: { lines?: AllergyHit[] } }
  return e.code === 'allergy' && e.details?.lines ? e.details.lines : null
}

/**
 * Asks the person when food meets an allergy somewhere other than at the moment of adding: sending, moving,
 * accepting a guest's order, repeating a round. `ask` returns false for any other error.
 */
export function useAllergyQuestion(goOn?: string) {
  const t = useT('ordering')
  const localName = useLocalName()
  const words = useFoodWords()
  const [question, setQuestion] = useState<{ hits: AllergyHit[]; yes: () => void } | null>(null)
  const ask = (error: unknown, yes: (hits: AllergyHit[]) => void): boolean => {
    const hits = allergyHits(error)
    if (hits) setQuestion({ hits, yes: () => yes(hits) })
    return hits !== null
  }
  const dialog = question && (
    <Dialog
      open
      size="sm"
      onClose={() => setQuestion(null)}
      title={t('allergy.title')}
      footer={
        <>
          <Button size="lg" variant="secondary" onClick={() => setQuestion(null)}>
            {t('common:cancel')}
          </Button>
          <Button
            size="lg"
            variant="danger"
            onClick={() => {
              setQuestion(null)
              question.yes()
            }}
          >
            {goOn ?? t('allergy.go_on')}
          </Button>
        </>
      }
    >
      <ul className="grid gap-2 text-lg font-semibold text-danger">
        {question.hits.map((hit, i) => (
          <li key={hit.lineId ?? hit.index ?? i}>
            {localName(hit)}: {words.allergens(hit.allergens)}
          </li>
        ))}
      </ul>
    </Dialog>
  )
  return { ask, dialog }
}
