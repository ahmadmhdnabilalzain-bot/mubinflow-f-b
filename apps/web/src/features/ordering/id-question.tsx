import { type Order, orderingApi, type SellableItem, type ServeKind } from '@mubinflow/contracts'
import { useRef, useState } from 'react'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Dialog, useErrorText, useToast } from '@/shared/ui'
import type { BasketLine } from './basket.ts'

export interface AgeAsked {
  kind: ServeKind
  minAge: number
}

const DOCUMENTS = ['emirates_id', 'passport', 'driving_licence', 'gcc_id'] as const

/** The highest age anything tapped asks for, a set menu's dishes included. */
export function ageAsked(
  lines: readonly BasketLine[],
  items: ReadonlyMap<string, SellableItem>,
): AgeAsked | null {
  const dishes = lines.flatMap((line) => [line.menuItemId, ...(line.choices ?? []).map((c) => c.menuItemId)])
  const asked = dishes.flatMap((id) => {
    const item = items.get(id)
    return item?.minAge ? [{ kind: item.type === 'shisha' ? 'shisha' : 'alcohol', minAge: item.minAge }] : []
  }) as AgeAsked[]
  return asked.toSorted((a, b) => b.minAge - a.minAge)[0] ?? null
}

/** The server's "check the ID first", if that is what an error says. */
export const idAsked = (error: unknown): AgeAsked | null => {
  const e = error as { code?: string; details?: AgeAsked }
  return e.code === 'id_check' && e.details ? e.details : null
}

/**
 * Asks for an ID before alcohol or shisha, once per order, and writes the answer into the compliance log.
 * `ensure` goes straight on when the order was checked already; `ask` answers the server's refusal.
 */
export function useIdQuestion(order: Pick<Order, 'id' | 'idCheckedAge'> | null) {
  const t = useT('ordering')
  const toast = useToast()
  const errorText = useErrorText('ordering')
  const [question, setQuestion] = useState<(AgeAsked & { orderId: string; after: () => void }) | null>(null)
  // The order on screen lags behind the answer by a moment. Kept per order: the counter serves many.
  const checked = useRef(new Map<string, number>())
  const answer = useAction(orderingApi.idCheck, { refreshes: [orderingApi.order] })

  /** The counter makes its order only when it needs one, and names it here. */
  const ensure = (asked: AgeAsked | null, then: () => void, orderId = order?.id) => {
    const known = Math.max(
      orderId === order?.id ? (order?.idCheckedAge ?? 0) : 0,
      orderId ? (checked.current.get(orderId) ?? 0) : 0,
    )
    if (!orderId || !asked || known >= asked.minAge) then()
    else setQuestion({ ...asked, orderId, after: then })
  }
  const ask = (error: unknown, retry: () => void, orderId = order?.id): boolean => {
    const asked = idAsked(error)
    if (asked && orderId) setQuestion({ ...asked, orderId, after: retry })
    return asked !== null
  }
  const say = (document: (typeof DOCUMENTS)[number] | 'none', reason?: 'under_age' | 'no_id') => {
    if (!question) return
    const { kind, minAge, orderId, after } = question
    const passed = document !== 'none'
    answer.mutate(
      {
        params: { id: orderId },
        body: { kind, outcome: passed ? 'passed' : 'refused', document, reason: reason ?? null },
      },
      {
        onSuccess: () => {
          setQuestion(null)
          if (!passed) return
          checked.current.set(orderId, Math.max(checked.current.get(orderId) ?? 0, minAge))
          after()
        },
        onError: (e) => toast('error', errorText(e)),
      },
    )
  }

  const dialog = question && (
    <Dialog open size="sm" onClose={() => setQuestion(null)} title={t('id.title')}>
      <div className="grid gap-3">
        <p className="text-lg font-semibold">{t(`id.question.${question.kind}`, { age: question.minAge })}</p>
        {DOCUMENTS.map((document) => (
          <Button key={document} size="lg" busy={answer.isPending} onClick={() => say(document)}>
            {t(`id.document.${document}`)}
          </Button>
        ))}
        <Button size="lg" variant="danger" onClick={() => say('none', 'no_id')}>
          {t('id.no_id')}
        </Button>
        <Button size="lg" variant="danger" onClick={() => say('none', 'under_age')}>
          {t('id.under_age', { age: question.minAge })}
        </Button>
      </div>
    </Dialog>
  )
  return { ensure, ask, dialog }
}
