import { type ContainerBoard, type ContainerLoan, containersApi } from '@mubinflow/contracts'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ExportButton,
  PageHeader,
  PrintButton,
  QueryView,
} from '@/shared/ui'
import { ContainerDialog, LendDialog, ReturnDialog } from './dialogs'

/** Who has which pot, since when, and what is held for it. */
export default function ContainersPage() {
  const t = useT('segments')
  const name = useLocalName()
  const board = useApi(containersApi.board, { live: ['containers'] })
  const { can } = useSession()
  const [lending, setLending] = useState(false)
  const [editing, setEditing] = useState<ContainerBoard['containers'][number] | 'new' | null>(null)
  const containers = board.data?.containers ?? []
  return (
    <>
      <PageHeader
        title={t('containers.title')}
        intro={t('containers.intro')}
        actions={
          <>
            <ExportButton
              fileName="containers-out"
              rows={board.data?.loans ?? []}
              columns={[
                { header: t('containers.what'), value: (l) => name(l) },
                { header: t('containers.who'), value: (l) => l.holderName },
                { header: t('containers.phone'), value: (l) => l.holderPhone ?? '' },
                { header: t('containers.out_now'), kind: 'number', value: (l) => l.outstanding },
                { header: t('containers.since'), value: (l) => l.outAt.slice(0, 10) },
                { header: t('containers.due'), value: (l) => l.dueOn ?? '' },
                { header: t('containers.held'), kind: 'money', value: (l) => l.heldFils },
              ]}
            />
            <PrintButton />
            {containers.length > 0 && (
              <Button
                size="lg"
                icon={<Plus className="size-4" aria-hidden />}
                onClick={() => setLending(true)}
              >
                {t('containers.lend')}
              </Button>
            )}
          </>
        }
      />
      <QueryView query={board}>
        {(data) =>
          data.containers.length === 0 ? (
            <EmptyState
              title={t('containers.none')}
              body={t('containers.none_body')}
              action={
                can('segments.setup') && (
                  <Button onClick={() => setEditing('new')}>{t('containers.add')}</Button>
                )
              }
            />
          ) : (
            <div className="grid max-w-3xl gap-4">
              {data.loans.length === 0 && <p>{t('containers.all_home')}</p>}
              <ul className="grid gap-3">
                {data.loans.map((loan) => (
                  <li key={loan.id} aria-label={loan.holderName}>
                    <Loan loan={loan} />
                  </li>
                ))}
              </ul>
              <Card
                title={t('containers.ours')}
                actions={
                  can('segments.setup') && (
                    <Button variant="quiet" onClick={() => setEditing('new')}>
                      {t('containers.add')}
                    </Button>
                  )
                }
              >
                <ul className="grid gap-2">
                  {data.containers.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="font-medium">{name(c)}</span>
                        {' · '}
                        {t('containers.count', { here: c.owned - c.out, owned: c.owned })}
                      </span>
                      {can('segments.setup') && (
                        <Button variant="quiet" onClick={() => setEditing(c)}>
                          {t('containers.change', { name: name(c) })}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          )
        }
      </QueryView>
      {lending && <LendDialog containers={containers} onClose={() => setLending(false)} />}
      {editing && (
        <ContainerDialog container={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </>
  )
}

function Loan({ loan }: { loan: ContainerLoan }) {
  const t = useT('segments')
  const name = useLocalName()
  const format = useFormat()
  const [returning, setReturning] = useState(false)
  return (
    <Card
      title={loan.holderName}
      actions={
        loan.overdue ? (
          <Badge tone="warn">{t('containers.overdue')}</Badge>
        ) : loan.outstanding === 0 ? (
          <Badge tone="danger">{t('containers.not_back')}</Badge>
        ) : null
      }
    >
      <div className="grid gap-1">
        <p className="font-medium">
          {loan.outstanding > 0
            ? t('containers.has', { count: loan.outstanding, name: name(loan) })
            : t('containers.lost', { count: loan.lost, name: name(loan) })}
        </p>
        <p className="text-sm text-ink-soft">
          {t('containers.since_by', { date: format.date(loan.outAt), by: loan.outByName })}
          {loan.dueOn && ` · ${t('containers.due_on', { date: format.date(loan.dueOn) })}`}
        </p>
        {loan.holderPhone && (
          <p className="text-sm">
            <bdi dir="ltr">{loan.holderPhone}</bdi>
          </p>
        )}
        {loan.note && <p className="text-sm">{loan.note}</p>}
        <p>
          {loan.heldFils > 0
            ? t('containers.holding', { amount: format.money(loan.heldFils) })
            : t('containers.no_deposit')}
        </p>
        {loan.outstanding === 0 && loan.heldFils > 0 && (
          <p className="text-sm text-ink-soft">{t('containers.settle')}</p>
        )}
        {loan.outstanding > 0 && (
          <Button
            size="lg"
            variant="secondary"
            className="mt-2 justify-self-start"
            onClick={() => setReturning(true)}
          >
            {t('containers.came_back')}
          </Button>
        )}
      </div>
      {returning && <ReturnDialog loan={loan} onClose={() => setReturning(false)} />}
    </Card>
  )
}
