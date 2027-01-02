import { type DealView, dealroomApi } from '@mubinflow/contracts'
import { Languages } from 'lucide-react'
import { useParams } from 'react-router'
import { useApi } from '@/shared/api'
import { useI18n, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, EmptyState, Loading, PrintButton, Table } from '@/shared/ui'

/** What a buyer or franchise partner sees through their link. Read only, and every opening is recorded. */
export default function SaleFolderReading() {
  const { token = '' } = useParams()
  const t = useT('dealroom')
  const common = useT('common')
  const { lang, setLang } = useI18n()
  const view = useApi(dealroomApi.view, { params: { token } })
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl px-4 pb-10">
      <div className="flex justify-end gap-2 py-3 print:hidden">
        <Button
          variant="quiet"
          lang={lang === 'ar' ? 'en' : 'ar'}
          icon={<Languages className="size-4" aria-hidden />}
          onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
        >
          {common('language')}
        </Button>
        {view.data && <PrintButton />}
      </div>
      {view.error ? (
        <>
          <h1 className="sr-only">{t('title')}</h1>
          <EmptyState title={t('no_page')} body={t('no_page_body')} />
        </>
      ) : view.data ? (
        <Folder view={view.data} token={token} />
      ) : (
        <Loading />
      )}
    </main>
  )
}

function Folder({ view, token }: { view: DealView; token: string }) {
  const t = useT('dealroom')
  const { lang } = useI18n()
  const format = useFormat()
  const { months, balances, papers, branches } = view.figures
  return (
    <div className="grid gap-8">
      <header>
        <h1 className="text-2xl font-semibold">
          <bdi>{view.company}</bdi> · <bdi>{view.folder}</bdi>
        </h1>
        <p className="text-ink-soft">
          {t('for', { who: view.who, sealed: format.date(view.sealedAt), ends: format.date(view.endsAt) })}
        </p>
        <p className="text-sm text-ink-soft">{t('recorded')}</p>
        <ul className="mt-2 text-sm">
          {branches.map((b) => (
            <li key={b.name}>
              <bdi>{b.name}</bdi> · {b.emirate}
            </li>
          ))}
        </ul>
      </header>

      <section>
        <h2 className="mb-2 text-lg font-semibold">{t('figures')}</h2>
        {months.length === 0 ? (
          <p className="text-ink-soft">{t('no_figures')}</p>
        ) : (
          <>
            <Table
              caption={t('figures')}
              rows={[...months].reverse()}
              rowKey={(m) => m.month}
              columns={[
                {
                  key: 'month',
                  header: t('month'),
                  cell: (m) => (
                    <>
                      <bdi>{format.month(m.month)}</bdi>
                      {!m.closed && <span className="block text-sm text-warn">{t('not_closed')}</span>}
                    </>
                  ),
                },
                { key: 'sales', header: t('sales'), align: 'end', cell: (m) => format.amount(m.salesFils) },
                {
                  key: 'food',
                  header: t('food'),
                  align: 'end',
                  optional: true,
                  cell: (m) => format.amount(m.foodFils),
                },
                {
                  key: 'staff',
                  header: t('staff'),
                  align: 'end',
                  optional: true,
                  cell: (m) => format.amount(m.staffFils),
                },
                {
                  key: 'other',
                  header: t('other'),
                  align: 'end',
                  optional: true,
                  cell: (m) => format.amount(m.otherFils),
                },
                {
                  key: 'profit',
                  header: t('profit'),
                  align: 'end',
                  cell: (m) => format.amount(m.profitFils),
                },
              ]}
            />
            <p className="mt-1 text-sm text-ink-soft">{t('in_aed')}</p>
          </>
        )}
      </section>

      {balances.map((balance) => (
        <section key={balance.on}>
          <h2 className="mb-2 text-lg font-semibold">{t('balance_on', { date: format.date(balance.on) })}</h2>
          <Table
            caption={t('balance_on', { date: format.date(balance.on) })}
            rows={balance.rows}
            rowKey={(r) => r.name}
            columns={[
              { key: 'name', header: t('account'), cell: (r) => (lang === 'ar' ? r.nameAr : r.name) },
              { key: 'type', header: t('type'), optional: true, cell: (r) => t(`account_type.${r.type}`) },
              { key: 'fils', header: t('amount'), align: 'end', cell: (r) => format.amount(r.fils) },
            ]}
          />
        </section>
      ))}

      <section>
        <h2 className="mb-2 text-lg font-semibold">{t('papers')}</h2>
        <Table
          caption={t('papers')}
          rows={papers}
          rowKey={(p) => `${p.branch}-${p.title.en}`}
          columns={[
            {
              key: 'title',
              header: t('paper'),
              cell: (p) => (
                <>
                  {lang === 'ar' ? p.title.ar : p.title.en}
                  <span className="block text-sm text-ink-soft">
                    <bdi>{[p.branch, p.number].filter(Boolean).join(' · ')}</bdi>
                  </span>
                </>
              ),
            },
            {
              key: 'expires',
              header: t('expires'),
              cell: (p) => (p.expiresOn ? format.date(p.expiresOn) : ''),
            },
            { key: 'state', header: t('state'), cell: (p) => t(`paper_state.${p.state}`) },
          ]}
        />
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold">{t('documents')}</h2>
        <ul className="grid gap-2">
          {view.documents.map((d) => (
            <li key={d.id} className="rounded-control border border-line bg-surface p-3">
              <a
                href={`/api/public/dealroom/${token}/documents/${d.id}`}
                className="inline-flex min-h-11 items-center font-medium underline"
              >
                <bdi>{d.title}</bdi>
              </a>
              <p className="text-sm text-ink-soft">{t(`kind.${d.kind}`)}</p>
              <p className="text-xs break-all text-ink-soft">{t('fingerprint', { hash: d.sha256 ?? '' })}</p>
            </li>
          ))}
        </ul>
      </section>
      <p className="text-sm break-all text-ink-soft">{t('digest', { digest: view.digest })}</p>
    </div>
  )
}
