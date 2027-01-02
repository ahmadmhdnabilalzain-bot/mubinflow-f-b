import { nightlifeApi, type TerminalTask } from '@mubinflow/contracts'
import { useAction, useApi } from '@/shared/api'
import { useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Button, useErrorText, useToast } from '@/shared/ui'

/** What to do by hand on a card terminal that is not connected, with the amount and the code to type. */
export function TerminalTasks({
  tasks,
  onDone,
}: {
  tasks: readonly (TerminalTask & { id?: string })[]
  onDone?: (id: string) => void
}) {
  const t = useT('nightlife')
  const format = useFormat()
  if (tasks.length === 0) return null
  return (
    <div className="rounded-card border-2 border-brand bg-surface p-3 text-start" role="alert">
      <h2 className="font-semibold text-ink-soft">{t('terminal.title')}</h2>
      <ul className="grid gap-2">
        {tasks.map((task) => (
          <li key={task.id ?? task.code} className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-lg font-semibold">
              {t(`terminal.${task.action}`, { amount: format.money(task.amountFils), code: task.code })}
              <span className="block text-sm font-normal text-ink-soft">
                <bdi>{task.name}</bdi>
              </span>
            </span>
            {onDone && task.id && (
              <Button size="lg" variant="secondary" onClick={() => onDone(task.id as string)}>
                {t('terminal.done')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * On the bar and the till: everything still owed to the terminal. Read from the server, so it is there after a lost
 * answer or a reload, and it stays until somebody says it is done.
 */
export function PendingTerminalTasks() {
  const toast = useToast()
  const errorText = useErrorText('nightlife')
  const tasks = useApi(nightlifeApi.terminalTasks, { live: ['nightlife'] })
  const done = useAction(nightlifeApi.terminalTaskDone, { refreshes: [nightlifeApi.terminalTasks] })
  if (!tasks.data?.length) return null
  return (
    <div className="mb-3">
      <TerminalTasks
        tasks={tasks.data}
        onDone={(id) => done.mutate({ params: { id } }, { onError: (e) => toast('error', errorText(e)) })}
      />
    </div>
  )
}
