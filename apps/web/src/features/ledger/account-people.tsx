import { type AccountPerson, ledgerApi } from '@mubinflow/contracts'
import { type Fils, newId } from '@mubinflow/core'
import { type FormEvent, useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, MoneyField, TextField, useErrorText, useToast } from '@/shared/ui'

/** Who of the company may sign its bills, each with a limit for a month. */
export function AccountPeople({ accountId }: { accountId: string }) {
  const t = useT('ledger')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('ledger')
  const people = useApi(ledgerApi.accountPeople, { params: { id: accountId }, live: ['ledger'] })
  const [name, setName] = useState('')
  const [reference, setReference] = useState('')
  const [limit, setLimit] = useState<Fils | null>(null)
  const save = useAction(ledgerApi.saveAccountPerson, {
    refreshes: [ledgerApi.accountPeople, ledgerApi.houseAccountChoices],
  })
  const failed = { onError: (e: unknown) => toast('error', errorText(e)) }
  const put = (person: AccountPerson) =>
    save.mutate({ params: { id: accountId, personId: person.id }, body: person }, failed)
  const add = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(
      {
        params: { id: accountId, personId: newId() },
        body: { name, reference: reference || null, monthlyLimitFils: limit || null, active: true },
      },
      {
        ...failed,
        onSuccess: () => {
          setName('')
          setReference('')
          setLimit(null)
        },
      },
    )
  }
  return (
    <section className="grid gap-2 border-line border-t pt-3">
      <h3 className="font-semibold">{t('people.title')}</h3>
      <p className="text-sm text-ink-soft">{t('people.why')}</p>
      <ul className="divide-y divide-line">
        {people.data?.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span className={p.active ? '' : 'text-ink-soft line-through'}>
              {p.name}
              {p.reference ? ` (${p.reference})` : ''}
            </span>
            <span className="text-sm">
              {p.monthlyLimitFils === null
                ? t('people.no_limit')
                : t('people.limit', { amount: format.money(p.monthlyLimitFils) })}
            </span>
            <Button variant="quiet" size="sm" onClick={() => put({ ...p, active: !p.active })}>
              {t(p.active ? 'people.stop' : 'people.allow')}
            </Button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="grid gap-2">
        <TextField label={t('people.name')} value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label={t('people.reference')}
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
        <MoneyField label={t('people.month_limit')} value={limit} onChange={setLimit} />
        <div>
          <Button type="submit" variant="secondary" busy={save.isPending} disabled={!name.trim()}>
            {t('people.add')}
          </Button>
        </div>
      </form>
    </section>
  )
}
