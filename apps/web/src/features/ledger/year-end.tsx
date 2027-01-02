import { type FinancialYear, ledgerApi } from '@mubinflow/contracts'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useI18n, useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  QueryView,
  SelectField,
  Table,
  useErrorText,
  useToast,
} from '@/shared/ui'
import { useMemoText } from './common.tsx'

type Step = 'close' | 'reopen' | 'file'
const REFRESH = [ledgerApi.years, ledgerApi.lock, ledgerApi.statements]
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1)

/** The company's financial years: closing one, taking that back, and fixing it once its accounts are filed. */
export function FinancialYears() {
  const t = useT('ledger')
  const { lang } = useI18n()
  const format = useFormat()
  const name = useLocalName()
  const memo = useMemoText()
  const errorText = useErrorText('ledger')
  const toast = useToast()
  const { can } = useSession()
  const years = useApi(ledgerApi.years, { live: ['ledger'] })
  const settings = useApi(ledgerApi.settings, { live: ['ledger'] })
  const [asking, setAsking] = useState<{ step: Step; year: FinancialYear } | null>(null)
  const failed = (e: unknown) => {
    setAsking(null)
    toast('error', errorText(e))
  }
  const done = () => {
    setAsking(null)
    toast('done', t('common:saved'))
  }
  const close = useAction(ledgerApi.closeYear, { refreshes: REFRESH, onDone: done })
  const reopen = useAction(ledgerApi.reopenYear, { refreshes: REFRESH, onDone: done })
  const file = useAction(ledgerApi.fileYear, { refreshes: REFRESH, onDone: done })
  const save = useAction(ledgerApi.saveSettings, {
    refreshes: [...REFRESH, ledgerApi.settings],
    onDone: () => toast('done', t('common:saved')),
  })
  const monthName = (m: number) =>
    new Intl.DateTimeFormat(lang === 'ar' ? 'ar-AE' : 'en-GB', {
      month: 'long',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(2027, m - 1, 1)))
  const run = () => {
    if (!asking) return
    const body = { yearEnd: asking.year.to }
    const action = { close, reopen, file }[asking.step]
    action.mutate({ body }, { onError: failed })
  }
  return (
    <Card title={t('year.title')}>
      <div className="grid gap-4">
        <p className="text-ink-soft">{t('year.body')}</p>
        {can('ledger.manage') && settings.data && (
          <SelectField
            label={t('year.ends_in')}
            value={String(settings.data.yearEndMonth ?? 12)}
            onChange={(e) =>
              settings.data &&
              save.mutate(
                { body: { ...settings.data, yearEndMonth: Number(e.target.value) } },
                { onError: failed },
              )
            }
            options={MONTHS.map((m) => ({ value: String(m), label: monthName(m) }))}
          />
        )}
        <QueryView query={years}>
          {(data) => (
            <ul className="grid gap-4">
              {data.map((year) => (
                <li key={year.to} className="grid gap-2 border-line border-t pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {t('year.period', { from: format.date(year.from), to: format.date(year.to) })}
                    </span>
                    <Badge tone={year.state === 'open' ? 'warn' : 'good'}>{t(`year.${year.state}`)}</Badge>
                  </div>
                  <p>{t('year.result', { amount: format.money(year.resultFils) })}</p>
                  {year.nowResultFils !== year.resultFils && (
                    <p className="text-warn">{t('year.now', { amount: format.money(year.nowResultFils) })}</p>
                  )}
                  {year.changes.length > 0 && (
                    <div className="grid gap-1">
                      <p className="font-medium">{t('year.changes')}</p>
                      <ul className="divide-y divide-line">
                        {year.changes.map((c) => (
                          <li key={`${c.postedAt}:${c.totalFils}:${c.date}`} className="grid py-1">
                            <span className="flex justify-between gap-3">
                              <span>
                                {format.date(c.date)} {memo(c)}
                              </span>
                              <span className="num">{format.money(c.totalFils)}</span>
                            </span>
                            <span className="text-ink-soft text-sm">
                              {t('year.change_by', {
                                who: c.by ?? t('year.change_system'),
                                when: format.dateTime(c.postedAt),
                              })}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {year.closing.length > 0 && (
                    <details>
                      <summary className="cursor-pointer text-ink-soft">{t('year.closing')}</summary>
                      <Table
                        caption={t('year.closing')}
                        rows={year.closing}
                        rowKey={(r) => r.code}
                        columns={[
                          { key: 'account', header: t('account'), cell: (r) => `${r.code} ${name(r)}` },
                          {
                            key: 'debit',
                            header: t('books.debit'),
                            align: 'end',
                            cell: (r) => format.amount(r.debitFils),
                          },
                          {
                            key: 'credit',
                            header: t('books.credit'),
                            align: 'end',
                            cell: (r) => format.amount(r.creditFils),
                          },
                        ]}
                      />
                    </details>
                  )}
                  {can('ledger.manage') && year.over && year.state !== 'filed' && (
                    <div className="flex flex-wrap gap-2">
                      {year.state === 'open' ? (
                        <Button onClick={() => setAsking({ step: 'close', year })}>
                          {t('year.do_close')}
                        </Button>
                      ) : (
                        <>
                          <Button variant="secondary" onClick={() => setAsking({ step: 'reopen', year })}>
                            {t('year.do_reopen')}
                          </Button>
                          <Button onClick={() => setAsking({ step: 'file', year })}>
                            {t('year.do_file')}
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </QueryView>
      </div>
      <ConfirmDialog
        open={!!asking}
        onClose={() => setAsking(null)}
        onConfirm={run}
        title={asking ? t(`year.do_${asking.step}`) : ''}
        body={asking ? t(`year.${asking.step}_body`) : ''}
        action={asking ? t(`year.do_${asking.step}`) : ''}
        busy={close.isPending || reopen.isPending || file.isPending}
      />
    </Card>
  )
}
