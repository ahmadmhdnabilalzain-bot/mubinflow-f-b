import { peopleApi, type TaskList } from '@mubinflow/contracts'
import { Camera, Check, Image } from 'lucide-react'
import { useId, useState } from 'react'
import { useSession } from '@/entities/session'
import { fileUrl, uploadFile, useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { cx } from '@/shared/lib/cx'
import { Card, EmptyState, QueryView, useErrorText, useToast } from '@/shared/ui'

/** Today's opening and closing jobs, ticked with one touch. */
export function TaskLists() {
  const t = useT('people')
  const localName = useLocalName()
  const tasks = useApi(peopleApi.tasks, { live: ['people.tasks'] })
  return (
    <QueryView query={tasks}>
      {({ lists }) =>
        lists.length === 0 ? (
          <EmptyState title={t('tasks.none')} />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {lists.map((list) => (
              <Card key={list.id} title={`${localName(list)} · ${t(`tasks.moment.${list.moment}`)}`}>
                <p className="mb-3 text-sm text-ink-soft">
                  {t('tasks.progress', {
                    done: list.items.filter((i) => i.done).length,
                    total: list.items.length,
                  })}
                </p>
                <ul className="grid gap-2">
                  {list.items.map((item) => (
                    <TaskItem key={item.id} item={item} />
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        )
      }
    </QueryView>
  )
}

function TaskItem({ item }: { item: TaskList['items'][number] }) {
  // The photo is for whoever checks the work.
  const canSee = useSession().can('people.manage_tasks')
  const t = useT('people')
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('people')
  const inputId = useId()
  const [busy, setBusy] = useState(false)
  const options = { refreshes: [peopleApi.tasks] }
  const tick = useAction(peopleApi.tick, options)
  const untick = useAction(peopleApi.untick, options)
  const failed = (error: unknown) => toast('error', errorText(error))
  const title = useLocalName()({ name: item.title, nameAr: item.titleAr })
  const takePhoto = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    try {
      const { id } = await uploadFile(file, { origin: 'document' })
      await tick.mutateAsync({ params: { id: item.id }, body: { photoFileId: id } })
    } catch (error) {
      failed(error)
    } finally {
      setBusy(false)
    }
  }
  const row = 'flex min-h-14 w-full items-center gap-3 rounded-control border px-3 py-2 text-start'
  const box = (
    <span
      className={cx(
        'grid size-7 shrink-0 place-items-center rounded-full border-2',
        item.done ? 'border-brand bg-brand text-on-brand' : 'border-ink-soft',
      )}
    >
      {item.done && <Check className="size-4" strokeWidth={3} aria-hidden />}
    </span>
  )
  const text = (
    <span className="min-w-0 flex-1">
      <span className="block font-medium">{title}</span>
      {item.done && (
        <span className="block text-sm text-ink-soft">
          {t('tasks.doneBy', { name: item.done.by, time: format.time(item.done.at) })}
        </span>
      )}
    </span>
  )
  if (item.photoRequired && !item.done) {
    return (
      <li>
        <label
          htmlFor={inputId}
          className={cx(row, 'cursor-pointer border-line focus-within:outline-3 focus-within:outline-brand')}
        >
          {box}
          {text}
          <span className="flex items-center gap-1.5 text-sm font-medium text-brand">
            <Camera className="size-5" aria-hidden />
            {busy ? t('common:loading') : t('tasks.takePhoto')}
          </span>
          <input
            id={inputId}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => takePhoto(e.target.files?.[0])}
          />
        </label>
      </li>
    )
  }
  return (
    <li className="flex items-center gap-2">
      <button
        type="button"
        aria-pressed={!!item.done}
        aria-label={item.done ? t('tasks.untick', { title }) : t('tasks.tick', { title })}
        disabled={tick.isPending || untick.isPending}
        onClick={() =>
          item.done
            ? untick.mutate({ params: { id: item.id } }, { onError: failed })
            : tick.mutate({ params: { id: item.id }, body: {} }, { onError: failed })
        }
        className={cx(row, item.done ? 'border-brand/40 bg-brand-soft' : 'border-line hover:bg-sunken')}
      >
        {box}
        {text}
      </button>
      {item.done?.photoFileId && canSee && (
        <a
          href={fileUrl(item.done.photoFileId)}
          target="_blank"
          rel="noreferrer"
          aria-label={t('tasks.seePhoto')}
          title={t('tasks.seePhoto')}
          className="grid size-14 shrink-0 place-items-center rounded-control border border-line"
        >
          <Image className="size-5" aria-hidden />
        </a>
      )}
    </li>
  )
}
