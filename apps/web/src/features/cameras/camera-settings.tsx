import { type CameraSettings, insightsApi } from '@mubinflow/contracts'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { Button, Card, TextField, useErrorText, useToast } from '@/shared/ui'

/** The addresses into the venue's own camera system, one for each camera. */
export function CameraSettingsCard() {
  const { can, branch } = useSession()
  return can('identity.manage_company') && branch ? <Loaded key={branch.id} /> : null
}

function Loaded() {
  const state = useApi(insightsApi.cameraSettings)
  return state.data ? <Form saved={state.data} /> : null
}

function Form({ saved }: { saved: CameraSettings }) {
  const t = useT('insights')
  const toast = useToast()
  const errorText = useErrorText('insights')
  const [rows, setRows] = useState(() => saved.cameras.map((c) => ({ ...c, key: crypto.randomUUID() })))
  const save = useAction(insightsApi.saveCameraSettings, {
    refreshes: [insightsApi.cameraSettings, insightsApi.camerasHere],
    onDone: () => toast('done', t('common:saved')),
  })
  const set = (key: string, change: { name?: string; pattern?: string }) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)))
  return (
    <Card title={t('camera.title')} className="mt-6 max-w-3xl">
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate(
            { body: { ...saved, cameras: rows.map(({ name, pattern }) => ({ name, pattern })) } },
            { onError: (error) => toast('error', errorText(error)) },
          )
        }}
      >
        <p className="text-ink-soft">
          {t('camera.intro', { start: '[start]', end: '[end]', date: '[date]', time: '[time]' })}
        </p>
        <p className="text-sm text-ink-soft">{t('camera.privacy')}</p>
        {rows.map((row) => (
          <div key={row.key} className="grid gap-2 sm:grid-cols-[12rem_1fr_auto] sm:items-end">
            <TextField
              label={t('camera.name')}
              value={row.name}
              onChange={(e) => set(row.key, { name: e.target.value })}
            />
            <TextField
              label={t('camera.address')}
              dir="ltr"
              value={row.pattern}
              onChange={(e) => set(row.key, { pattern: e.target.value })}
            />
            <Button
              variant="quiet"
              icon={<Trash2 className="size-4" aria-hidden />}
              onClick={() => setRows((all) => all.filter((r) => r.key !== row.key))}
            >
              {t('common:delete')}
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            icon={<Plus className="size-4" aria-hidden />}
            onClick={() => setRows((all) => [...all, { key: crypto.randomUUID(), name: '', pattern: '' }])}
          >
            {t('camera.add')}
          </Button>
          <Button type="submit" busy={save.isPending}>
            {t('common:save')}
          </Button>
        </div>
      </form>
    </Card>
  )
}
