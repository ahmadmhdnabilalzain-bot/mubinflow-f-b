import type { LibraryChoice, LibraryIngredientPlan, LibraryOwnIngredient } from '@mubinflow/contracts'
import { useLocalName, useT } from '@/shared/i18n'
import { SelectField, TextField } from '@/shared/ui'

/** What the person answered about one ingredient. use is empty while an unsure one is not answered. */
export interface Answer {
  use: string
  gramsPerPiece: string
}

export const firstAnswer = (i: LibraryIngredientPlan, canCreate: boolean): Answer => ({
  // Someone who may not add ingredients leaves out what the store room does not have.
  use:
    i.match === 'sure'
      ? (i.candidates[0]?.id ?? '')
      : i.match === 'new'
        ? canCreate
          ? 'create'
          : 'leave'
        : '',
  gramsPerPiece: i.gramsPerPiece === null ? '' : String(i.gramsPerPiece),
})

/** A recipe in grams against a store room that counts pieces, or the other way round, needs the weight of one. */
const needsWeight = (plan: LibraryIngredientPlan, own: LibraryOwnIngredient | undefined) =>
  own !== undefined && (own.baseUnit === 'pc') !== (plan.baseUnit === 'pc')

export function toChoices(
  plans: readonly LibraryIngredientPlan[],
  answers: Record<string, Answer>,
  canCreate: boolean,
): LibraryChoice[] {
  return plans.map((p) => {
    const answer = answers[p.key] ?? firstAnswer(p, canCreate)
    const grams = Number(answer.gramsPerPiece)
    return { key: p.key, use: answer.use, gramsPerPiece: grams > 0 ? grams : null }
  })
}

/** Which of the venue's ingredients each recipe line means. Only the unsure ones have to be answered. */
export function IngredientQuestions({
  plans,
  own,
  answers,
  canCreate,
  onChange,
}: {
  plans: LibraryIngredientPlan[]
  own: LibraryOwnIngredient[]
  answers: Record<string, Answer>
  canCreate: boolean
  onChange: (key: string, answer: Answer) => void
}) {
  const t = useT('library')
  const localName = useLocalName()
  const byName = [...own].sort((a, b) => localName(a).localeCompare(localName(b)))
  const row = (plan: LibraryIngredientPlan) => {
    const answer = answers[plan.key] ?? firstAnswer(plan, canCreate)
    const picked = own.find((o) => o.id === answer.use)
    const likely = plan.candidates.map((c) => c.id)
    const option = (o: LibraryOwnIngredient) => ({
      value: o.id,
      label: t('ingredients.mine', { name: localName(o), unit: t(`unit.${o.baseUnit}`) }),
    })
    return (
      <li key={plan.key} className="grid gap-3 md:grid-cols-[minmax(0,1fr)_10rem]">
        <SelectField
          label={localName(plan)}
          placeholder={plan.match === 'unsure' ? t('ingredients.choose') : undefined}
          error={plan.match === 'unsure' && !answer.use ? t('ingredients.needed') : undefined}
          value={answer.use}
          onChange={(e) => onChange(plan.key, { ...answer, use: e.target.value })}
          options={[
            ...(canCreate ? [{ value: 'create', label: t('ingredients.create') }] : []),
            ...plan.candidates.map(option),
            ...byName.filter((o) => !likely.includes(o.id)).map(option),
            { value: 'leave', label: t('ingredients.leave') },
          ]}
        />
        {needsWeight(plan, picked) && (
          <TextField
            label={t('ingredients.weight', { name: localName(plan) })}
            type="number"
            min={0}
            dir="ltr"
            value={answer.gramsPerPiece}
            onChange={(e) => onChange(plan.key, { ...answer, gramsPerPiece: e.target.value })}
          />
        )}
      </li>
    )
  }
  const group = (match: LibraryIngredientPlan['match']) => plans.filter((p) => p.match === match)
  const unsure = group('unsure')
  const fold = (match: 'new' | 'sure', title: string) => {
    const list = group(match)
    if (list.length === 0) return null
    return (
      <details className="rounded-card border border-line">
        <summary className="flex min-h-12 cursor-pointer items-center px-4 py-2 font-medium">{title}</summary>
        <ul className="grid gap-4 border-t border-line p-4">{list.map(row)}</ul>
      </details>
    )
  }
  return (
    <div className="grid gap-4">
      {unsure.length > 0 && (
        <>
          <p className="font-medium">{t('ingredients.unsure', { count: unsure.length })}</p>
          <ul className="grid gap-4">{unsure.map(row)}</ul>
        </>
      )}
      {fold('sure', t('ingredients.found', { count: group('sure').length }))}
      {fold('new', t(canCreate ? 'ingredients.new' : 'ingredients.missing', { count: group('new').length }))}
    </div>
  )
}
