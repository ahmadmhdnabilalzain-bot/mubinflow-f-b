import type { Recorded } from '@mubinflow/contracts'
import { type LogEntry, stockApi, WASTE_REASONS } from '@mubinflow/contracts'
import { CookingPot, Trash2, UtensilsCrossed } from 'lucide-react'
import { useState } from 'react'
import type { z } from 'zod'
import { QtyField, useUnits } from '@/features/stock/units'
import { fileUrl, uploadFile, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { markSeen, seenKeys, useSending } from '@/shared/lib/sending-key.ts'
import {
  AlreadySaved,
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  PageHeader,
  QueryView,
  SavedLately,
  SelectField,
  Table,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

type Kind = LogEntry['kind']

export default function LogPage() {
  const t = useT('stock')
  const name = useLocalName()
  const format = useFormat()
  const [adding, setAdding] = useState<Kind | null>(null)
  const log = useApi(stockApi.log, { live: ['stock'] })
  const amount = (e: LogEntry) =>
    e.baseUnit ? format.qty(e.qty, e.baseUnit) : t('log.portions', { count: e.qty / 1_000 })
  const icons = { waste: Trash2, staff_meal: UtensilsCrossed, production: CookingPot }
  return (
    <>
      <PageHeader
        title={t('log.title')}
        intro={t('log.intro')}
        actions={
          <ExportButton
            fileName="waste-and-preparation"
            rows={log.data ?? []}
            columns={[
              { header: t('log.when'), kind: 'date', value: (e) => e.at },
              { header: t('log.kind'), value: (e) => t(`log.is.${e.kind}`) },
              { header: t('log.what'), value: name },
              { header: t('log.amount'), value: amount },
              { header: t('log.reason'), value: (e) => (e.reason ? t(`reason.${e.reason}`) : '') },
              { header: t('list.value'), kind: 'money', value: (e) => e.valueFils },
            ]}
          />
        }
      />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {(['waste', 'staff_meal', 'production'] as const).map((kind) => {
          const Icon = icons[kind]
          return (
            <Button
              key={kind}
              size="lg"
              variant={kind === 'waste' ? 'primary' : 'secondary'}
              icon={<Icon className="size-6" aria-hidden />}
              onClick={() => setAdding(kind)}
            >
              {t(`log.add.${kind}`)}
            </Button>
          )
        })}
      </div>
      <QueryView query={log}>
        {(entries) =>
          entries.length === 0 ? (
            <EmptyState title={t('log.empty')} body={t('log.empty_body')} />
          ) : (
            <Table
              caption={t('log.title')}
              rows={entries}
              rowKey={(e) => e.id}
              columns={[
                {
                  key: 'what',
                  header: t('log.what'),
                  cell: (e) => (
                    <span>
                      {name(e)}
                      <span className="block text-sm text-ink-soft">
                        {t(`log.is.${e.kind}`)}
                        {e.reason ? `${t('list.comma')}${t(`reason.${e.reason}`)}` : ''}
                      </span>
                      {e.photoFileId && (
                        <a
                          className="text-sm font-medium text-brand underline"
                          href={fileUrl(e.photoFileId)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {t('log.see_photo')}
                        </a>
                      )}
                    </span>
                  ),
                },
                { key: 'qty', header: t('log.amount'), align: 'end', cell: (e) => <bdi>{amount(e)}</bdi> },
                { key: 'by', header: t('count.by'), optional: true, cell: (e) => e.by },
                { key: 'at', header: t('log.when'), optional: true, cell: (e) => format.dateTime(e.at) },
                // Somebody who may not see costs gets no column of blanks.
                ...(entries.some((e) => e.valueFils !== null)
                  ? [
                      {
                        key: 'value',
                        header: t('list.value'),
                        align: 'end' as const,
                        optional: true,
                        cell: (e: (typeof entries)[number]) =>
                          e.valueFils === null ? '' : format.money(e.valueFils),
                      },
                    ]
                  : []),
              ]}
            />
          )
        }
      </QueryView>
      {adding && <Record kind={adding} onClose={() => setAdding(null)} />}
    </>
  )
}

function Record({ kind, onClose }: { kind: Kind; onClose: () => void }) {
  const t = useT('stock')
  const name = useLocalName()
  const units = useUnits()
  const toast = useToast()
  const errorText = useErrorText('stock')
  const choices = useApi(stockApi.choices)
  const [what, setWhat] = useState('')
  const [qty, setQty] = useState<number | null>(null)
  const [actual, setActual] = useState<number | null>(null)
  const [portions, setPortions] = useState('1')
  const [reason, setReason] = useState('')
  const [note, setNote] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [tried, setTried] = useState(false)
  const format = useFormat()
  const sending = useSending()
  const [changed, setChanged] = useState(false)
  /** Saved the first time, and the form was changed since: say what is there. */
  const [kept, setKept] = useState<z.output<typeof Recorded>['already']>()
  const done = ({ already }: z.output<typeof Recorded>) => {
    sending.answered()
    if (already && changed) return setKept(already)
    toast(
      'done',
      already ? t('common:saved_before', { time: format.dateTime(already.at) }) : t('common:saved'),
    )
    onClose()
  }
  const refreshes = [stockApi.log, stockApi.list, stockApi.detail]
  const record = useAction(stockApi.recordUsage, { refreshes, onDone: done })
  const produce = useAction(stockApi.produce, { refreshes, onDone: done })
  const [type, id = ''] = what.split(':')
  const ingredient = choices.data?.ingredients.find((i) => i.id === id)
  const amount = type === 'd' ? Math.round(Number(portions) * 1_000) || null : qty
  const error = record.error ?? produce.error

  const submit = async (another = false) => {
    setTried(true)
    if (!what || !amount || (kind === 'waste' && !reason)) return
    if (kind === 'production') {
      const said = { ingredientId: id, plannedQty: amount, actualQty: actual }
      const form = sending.form(said)
      setChanged(form.changed)
      produce.mutate({ body: { ...said, sendingKey: form.key, seenKeys: seenKeys(), another } })
      return
    }
    let photoFileId: string | null = null
    if (photo) photoFileId = (await uploadFile(photo, { origin: 'document' })).id
    const said = {
      kind,
      ...(type === 'd' ? { menuItemId: id } : { ingredientId: id }),
      qty: amount,
      reason: kind === 'waste' ? (reason as (typeof WASTE_REASONS)[number]) : null,
      note: note || null,
    }
    const form = sending.form(said)
    setChanged(form.changed)
    record.mutate({ body: { ...said, photoFileId, sendingKey: form.key, seenKeys: seenKeys(), another } })
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t(`log.add.${kind}`)}
      footer={
        <Button
          size="lg"
          busy={record.isPending || produce.isPending}
          disabled={kept !== undefined}
          onClick={() => submit()}
        >
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <SavedLately
          error={error}
          busy={record.isPending || produce.isPending}
          onAnother={() => submit(true)}
          onSame={(key) => {
            markSeen(key)
            onClose()
          }}
        />
        {error && error.code !== 'saved_lately' && (
          <p role="alert" className="text-danger">
            {errorText(error)}
          </p>
        )}
        {kept && (
          <AlreadySaved
            title={t('log.already')}
            lines={[
              `${name(kept)}: ${kept.baseUnit ? format.qty(kept.qty, kept.baseUnit) : t('log.portions', { count: kept.qty / 1_000 })}`,
            ]}
          />
        )}
        <SelectField
          label={kind === 'production' ? t('log.made') : t('log.what')}
          value={what}
          onChange={(e) => {
            setWhat(e.target.value)
            setQty(null)
          }}
          placeholder={t('recipe.choose')}
          error={tried && !what ? t('common:validation.required') : undefined}
          options={[
            ...(choices.data?.ingredients ?? [])
              .filter((i) => kind !== 'production' || (i.kind === 'prepared' && i.stocked))
              .map((i) => ({ value: `i:${i.id}`, label: name(i) })),
            ...(kind === 'production'
              ? []
              : (choices.data?.dishes ?? []).map((d) => ({
                  value: `d:${d.menuItemId}`,
                  label: `${name(d)} (${t('log.dish')})`,
                }))),
          ]}
        />
        {kind === 'production' &&
          choices.data &&
          !choices.data.ingredients.some((i) => i.kind === 'prepared' && i.stocked) && (
            <p className="text-ink-soft">{t('log.no_prepared')}</p>
          )}
        {type === 'd' ? (
          <TextField
            label={t('log.portion_count')}
            inputMode="decimal"
            dir="ltr"
            value={portions}
            onChange={(e) => setPortions(e.target.value)}
          />
        ) : (
          ingredient && (
            <>
              <QtyField
                key={what}
                large
                label={kind === 'production' ? t('log.planned') : t('log.amount')}
                value={qty}
                units={units(ingredient)}
                onChange={setQty}
              />
              {kind === 'production' && (
                <QtyField
                  key={`actual:${what}`}
                  large
                  label={t('log.actual')}
                  value={actual}
                  units={units(ingredient)}
                  onChange={setActual}
                />
              )}
            </>
          )
        )}
        {tried && what && !amount && <p className="text-danger">{t('recipe.qty_needed')}</p>}
        {kind === 'waste' && (
          <>
            <SelectField
              label={t('log.reason')}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('recipe.choose')}
              error={tried && !reason ? t('common:validation.required') : undefined}
              options={WASTE_REASONS.map((r) => ({ value: r, label: t(`reason.${r}`) }))}
            />
            <label className="grid gap-1.5 text-sm font-medium">
              {t('log.photo')}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
              />
            </label>
          </>
        )}
        {kind !== 'production' && (
          <TextField label={t('log.note')} value={note} onChange={(e) => setNote(e.target.value)} />
        )}
      </div>
    </Dialog>
  )
}
