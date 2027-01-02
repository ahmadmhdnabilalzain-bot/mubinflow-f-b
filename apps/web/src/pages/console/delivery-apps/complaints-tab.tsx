import { type Complaint, type ComplaintState, channelsApi } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { fileUrl, uploadFile, useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import {
  Button,
  Dialog,
  EmptyState,
  ExportButton,
  MoneyField,
  PrintButton,
  QueryView,
  SelectField,
  Table,
  TextArea,
  TextField,
  useErrorText,
  useToast,
} from '@/shared/ui'

const STATES = ['open', 'sent', 'won', 'lost'] as const

/** A missing item or a bad delivery, with its picture, until the app has answered. */
export function ComplaintsTab() {
  const t = useT('channels')
  const format = useFormat()
  const complaints = useApi(channelsApi.complaints, { live: ['channels'] })
  const [editing, setEditing] = useState<Complaint | 'new' | null>(null)
  const add = (
    <Button size="lg" onClick={() => setEditing('new')}>
      {t('complaint.add')}
    </Button>
  )
  return (
    <>
      <QueryView query={complaints}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title={t('complaint.none')} body={t('complaint.none_hint')} action={add} />
          ) : (
            <div className="grid gap-3">
              <div className="flex flex-wrap gap-2">
                {add}
                <ExportButton
                  fileName={t('tab.complaints')}
                  rows={rows}
                  columns={[
                    { header: t('complaint.when'), kind: 'datetime', value: (r) => r.loggedAt },
                    { header: t('menu.app'), value: (r) => r.appName },
                    { header: t('complaint.code'), value: (r) => r.code },
                    { header: t('complaint.what'), value: (r) => r.what, width: 40 },
                    { header: t('complaint.amount'), kind: 'money', value: (r) => r.amountFils },
                    { header: t('complaint.state_label'), value: (r) => t(`complaint.state.${r.state}`) },
                  ]}
                />
                <PrintButton />
              </div>
              <Table
                caption={t('tab.complaints')}
                rows={rows}
                rowKey={(r) => r.id}
                onOpen={setEditing}
                openLabel={(r) => t('complaint.edit', { code: r.code })}
                columns={[
                  { key: 'code', header: t('complaint.code'), cell: (r) => `${r.appName} ${r.code}` },
                  { key: 'what', header: t('complaint.what'), cell: (r) => r.what },
                  { key: 'amount', header: t('complaint.amount'), cell: (r) => format.money(r.amountFils) },
                  {
                    key: 'state',
                    header: t('complaint.state_label'),
                    cell: (r) => t(`complaint.state.${r.state}`),
                  },
                ]}
              />
            </div>
          )
        }
      </QueryView>
      {editing && (
        <ComplaintDialog complaint={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </>
  )
}

function ComplaintDialog({ complaint, onClose }: { complaint: Complaint | null; onClose: () => void }) {
  const t = useT('channels')
  const toast = useToast()
  const errorText = useErrorText('channels')
  const apps = useApi(channelsApi.apps)
  const live = (apps.data?.apps ?? []).filter((a) => !a.archived)
  const [id] = useState(() => complaint?.id ?? newId())
  const [app, setApp] = useState(complaint?.appId ?? '')
  const [code, setCode] = useState(complaint?.code ?? '')
  const [what, setWhat] = useState(complaint?.what ?? '')
  const [amount, setAmount] = useState<number | null>(complaint?.amountFils ?? null)
  const [state, setState] = useState<ComplaintState>(complaint?.state ?? 'open')
  const [picture, setPicture] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const save = useAction(channelsApi.saveComplaint, { refreshes: [channelsApi.complaints] })
  const appId = app || live[0]?.id || ''
  const submit = async () => {
    setBusy(true)
    try {
      const fileId = picture
        ? (await uploadFile(picture, { origin: 'document' })).id
        : (complaint?.fileId ?? null)
      await save.mutateAsync({
        params: { id },
        body: { appId, code: code.trim(), what: what.trim(), amountFils: amount ?? 0, fileId, state },
      })
      onClose()
    } catch (e) {
      toast('error', errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={complaint ? t('complaint.edit', { code: complaint.code }) : t('complaint.add')}
      footer={
        <Button busy={busy} disabled={!appId || !code.trim() || what.trim().length < 3} onClick={submit}>
          {t('common:save')}
        </Button>
      }
    >
      <div className="grid gap-3">
        <SelectField
          label={t('menu.app')}
          value={appId}
          onChange={(e) => setApp(e.target.value)}
          options={live.map((a) => ({ value: a.id, label: a.name }))}
        />
        <TextField
          label={t('complaint.code')}
          dir="ltr"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <TextArea label={t('complaint.what')} value={what} onChange={(e) => setWhat(e.target.value)} />
        <MoneyField label={t('complaint.amount')} value={amount} onChange={setAmount} />
        <SelectField
          label={t('complaint.state_label')}
          value={state}
          onChange={(e) => setState(e.target.value as ComplaintState)}
          options={STATES.map((s) => ({ value: s, label: t(`complaint.state.${s}`) }))}
        />
        <TextField
          label={t('complaint.picture')}
          type="file"
          accept="image/*,application/pdf"
          onChange={(e) => setPicture(e.target.files?.[0] ?? null)}
        />
        {complaint?.fileId && (
          <a className="underline" href={fileUrl(complaint.fileId)} target="_blank" rel="noreferrer">
            {t('complaint.see_picture')}
          </a>
        )}
      </div>
    </Dialog>
  )
}
