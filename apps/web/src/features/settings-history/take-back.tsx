import { identityApi, type SettingChange } from '@mubinflow/contracts'
import { Undo2 } from 'lucide-react'
import { useSession } from '@/entities/session'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, Card, useErrorText, useToast } from '@/shared/ui'

/** Settings changed in the last day, each undone by one press. */
export function TakeBack() {
  const t = useT('identity')
  const query = useApi(identityApi.settingChanges, { live: ['settings'] })
  if (!query.data?.length) return null
  return (
    <Card title={t('takeback.title')} className="mb-5 max-w-3xl print:hidden">
      <p className="mb-3 text-ink-soft">{t('takeback.intro')}</p>
      <ul className="grid gap-2">
        {query.data.map((change) => (
          <One key={change.id} change={change} />
        ))}
      </ul>
    </Card>
  )
}

function One({ change }: { change: SettingChange }) {
  const t = useT('identity')
  const format = useFormat()
  const local = useLocalName()
  const toast = useToast()
  const errorText = useErrorText('identity')
  const { me } = useSession()
  const undo = useAction(identityApi.takeBackSetting, {
    refreshes: [identityApi.settingChanges],
    onDone: () => toast('done', t('takeback.done')),
  })
  const branch = me.branches.find((b) => b.id === change.branchId)
  const what = t(`setting.${change.key}`)
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line p-3">
      <span>
        <span className="font-semibold">{what}</span>
        {branch && me.branches.length > 1 && <span> · {local(branch)}</span>}
        <span className="block text-sm text-ink-soft">
          {t('takeback.by', { name: change.byName, at: format.dateTime(change.at) })}
          {change.takenBackBy && ` · ${t('takeback.taken', { name: change.takenBackBy })}`}
        </span>
      </span>
      {change.canTakeBack && (
        <Button
          variant="secondary"
          busy={undo.isPending}
          icon={<Undo2 className="size-4" aria-hidden />}
          aria-label={t('takeback.button_for', { what })}
          onClick={() =>
            undo.mutate({ params: { id: change.id } }, { onError: (e) => toast('error', errorText(e)) })
          }
        >
          {t('takeback.button')}
        </Button>
      )}
    </li>
  )
}
