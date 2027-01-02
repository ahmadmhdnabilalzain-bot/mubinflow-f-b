import { type TaxGroup, taxApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useLegalEntities } from '@/entities/legal-entity'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, Table, TextField, Toggle, useErrorText, useToast } from '@/shared/ui'

/** Asks whether some of the companies file together as a tax group. */
export function TaxGroupCard() {
  const group = useApi(taxApi.taxGroup, { live: ['tax'] }).data
  return group ? <GroupForm saved={group} key={JSON.stringify(group)} /> : null
}

function GroupForm({ saved }: { saved: TaxGroup }) {
  const t = useT('tax')
  const toast = useToast()
  const errorText = useErrorText('tax')
  const { can } = useSession()
  const { entities, nameOf } = useLegalEntities()
  const [members, setMembers] = useState(saved.members)
  const [trn, setTrn] = useState(saved.trn ?? '')
  const save = useAction(taxApi.saveTaxGroup, {
    refreshes: [taxApi.taxGroup, taxApi.vatReturn, taxApi.listVatReturns, taxApi.intercompany],
    onDone: () => toast('done', t('common:saved')),
  })
  const may = can('tax.file_returns')
  return (
    <Card title={t('group.title')}>
      <div className="grid gap-3">
        <p className={saved.answer === 'unasked' ? 'font-semibold' : 'text-ink-soft'}>
          {t(`group.${saved.answer}`)}
        </p>
        {may && (
          <>
            <div className="grid gap-1">
              {entities.map((e) => (
                <Toggle
                  key={e.id}
                  label={nameOf(e)}
                  checked={members.includes(e.id)}
                  onChange={(on) => setMembers(on ? [...members, e.id] : members.filter((m) => m !== e.id))}
                />
              ))}
            </div>
            <TextField
              label={t('group.trn')}
              dir="ltr"
              inputMode="numeric"
              value={trn}
              onChange={(e) => setTrn(e.target.value.replace(/\s/g, ''))}
              error={save.error ? errorText(save.error) : undefined}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                busy={save.isPending}
                onClick={() => save.mutate({ body: { answer: 'group', trn: trn || null, members } })}
              >
                {t('group.save')}
              </Button>
              <Button
                variant="secondary"
                busy={save.isPending}
                onClick={() => save.mutate({ body: { answer: 'separate', trn: null, members: [] } })}
              >
                {t('group.none')}
              </Button>
            </div>
          </>
        )}
      </div>
    </Card>
  )
}

/** Stock sent between two of the companies: the question about VAT, and the invoices. */
export function BetweenCompanies() {
  const t = useT('tax')
  const format = useFormat()
  const toast = useToast()
  const { can } = useSession()
  const { entities, nameOf } = useLegalEntities()
  const state = useApi(taxApi.intercompany, { live: ['tax'] }).data
  const answer = useAction(taxApi.saveIntercompany, {
    refreshes: [taxApi.intercompany, taxApi.vatReturn],
    onDone: () => toast('done', t('common:saved')),
  })
  if (!state || state.documents.length === 0) return null
  const name = (id: string) => {
    const entity = entities.find((e) => e.id === id)
    return entity ? nameOf(entity) : ''
  }
  return (
    <Card title={t('between.title')}>
      <div className="grid gap-3">
        <p className={state.answer === 'unasked' ? 'font-semibold' : 'text-ink-soft'}>
          {t(`between.${state.answer}`)}
        </p>
        {can('tax.file_returns') && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant={state.answer === 'charge' ? 'primary' : 'secondary'}
              busy={answer.isPending}
              onClick={() => answer.mutate({ body: { answer: 'charge' } })}
            >
              {t('between.choose_charge')}
            </Button>
            <Button
              variant={state.answer === 'accountant' ? 'primary' : 'secondary'}
              busy={answer.isPending}
              onClick={() => answer.mutate({ body: { answer: 'accountant' } })}
            >
              {t('between.choose_accountant')}
            </Button>
          </div>
        )}
        <Table
          caption={t('between.title')}
          rows={state.documents}
          rowKey={(d) => d.id}
          columns={[
            {
              key: 'number',
              header: t('invoices.number'),
              cell: (d) => (
                <a
                  className="underline underline-offset-4"
                  href={`/print/intercompany/${d.id}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <bdi dir="ltr">{d.number}</bdi>
                </a>
              ),
            },
            { key: 'date', header: t('invoices.date'), cell: (d) => format.date(d.date) },
            { key: 'from', header: t('from'), cell: (d) => name(d.fromEntityId) },
            { key: 'to', header: t('to'), cell: (d) => name(d.toEntityId) },
            { key: 'net', header: t('vat.amount'), align: 'end', cell: (d) => format.amount(d.netFils) },
            { key: 'vat', header: t('invoices.vat'), align: 'end', cell: (d) => format.amount(d.vatFils) },
          ]}
        />
      </div>
    </Card>
  )
}
