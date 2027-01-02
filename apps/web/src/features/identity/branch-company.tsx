import { identityApi } from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { useState } from 'react'
import { EntitySelect, useLegalEntities } from '@/entities/legal-entity'
import { useSession } from '@/entities/session'
import { useAction } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, TextField, useErrorText, useToast } from '@/shared/ui'

/** Which of the companies a branch sells for, and a move to another from a day on. */
export function BranchCompany({ branchId }: { branchId: string }) {
  const t = useT('identity')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('identity')
  const { me } = useSession()
  const { several, entities, entityOf, planned, nameOf } = useLegalEntities()
  const today = localDate(new Date())
  const current = entityOf(branchId, today)
  const next = planned(branchId, today)
  const [chosen, setChosen] = useState('')
  const [from, setFrom] = useState(today)
  const move = useAction(identityApi.moveBranch, {
    refreshes: [identityApi.legalEntities],
    onDone: () => toast('done', t('common:saved')),
  })
  if (!several || !current || me.node !== 'cloud') return null
  const value = chosen || current.id
  const upcoming = entities.find((e) => e.id === next?.entityId)
  return (
    <fieldset className="grid gap-3 rounded-card border border-line p-3">
      <legend className="px-1 font-semibold">{t('companies.of_branch')}</legend>
      {next && upcoming && (
        <p role="status">
          {t('companies.planned', { name: nameOf(upcoming), date: format.date(next.from) })}
        </p>
      )}
      <EntitySelect value={value} onChange={setChosen} />
      {value !== current.id && (
        <>
          <TextField
            label={t('companies.from')}
            hint={t('companies.from_hint')}
            type="date"
            min={today}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <Button
            variant="secondary"
            busy={move.isPending}
            onClick={() => move.mutate({ params: { id: branchId }, body: { entityId: value, from } })}
          >
            {t('companies.move')}
          </Button>
        </>
      )}
      {move.error && (
        <p role="alert" className="text-danger">
          {errorText(move.error)}
        </p>
      )}
    </fieldset>
  )
}
