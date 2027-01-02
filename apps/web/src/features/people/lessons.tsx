import { LESSON_TOPICS, type LessonTopic, peopleApi, type TrainingOverview } from '@mubinflow/contracts'
import { newId } from '@mubinflow/core'
import { useState } from 'react'
import { useAction, useApi } from '@/shared/api'
import { useLocalName, useT } from '@/shared/i18n'
import { useFormat } from '@/shared/i18n/format'
import { Badge, Button, Card, SelectField, useErrorText, useToast } from '@/shared/ui'

const POINTS = [1, 2, 3] as const

/** The lessons waiting for this person, each a minute's reading. */
export function MyLessons() {
  const t = useT('people')
  const toast = useToast()
  const errorText = useErrorText('people')
  const lessons = useApi(peopleApi.myLessons, { live: ['people.lessons'] })
  const read = useAction(peopleApi.readLesson, { refreshes: [peopleApi.myLessons] })
  const waiting = lessons.data?.filter((l) => !l.readAt) ?? []
  if (waiting.length === 0) return null
  return (
    <>
      {waiting.map((lesson) => (
        <Card key={lesson.id} title={t(`lesson.${lesson.topic}.title`)}>
          <ol className="mb-4 grid list-decimal gap-2 ps-5">
            {POINTS.map((n) => (
              <li key={n}>{t(`lesson.${lesson.topic}.p${n}`)}</li>
            ))}
          </ol>
          <Button
            size="lg"
            onClick={() =>
              read.mutate({ params: { id: lesson.id } }, { onError: (e) => toast('error', errorText(e)) })
            }
          >
            {t('my.lessonRead')}
          </Button>
        </Card>
      ))}
    </>
  )
}

/** For the manager: give a lesson by hand, and see who has read theirs. */
export function TeamLessons({ staff }: { staff: TrainingOverview['staff'] }) {
  const t = useT('people')
  const localName = useLocalName()
  const format = useFormat()
  const toast = useToast()
  const errorText = useErrorText('people')
  const lessons = useApi(peopleApi.lessons, { live: ['people.lessons'] })
  const [staffId, setStaffId] = useState('')
  const [topic, setTopic] = useState<LessonTopic>('offer')
  const give = useAction(peopleApi.giveLesson, {
    refreshes: [peopleApi.lessons],
    onDone: () => toast('done', t('lesson.given')),
  })
  const nameOf = (id: string) => {
    const person = staff.find((s) => s.id === id)
    return person ? localName(person) : ''
  }
  return (
    <Card title={t('lesson.heading')} className="print:hidden">
      <p className="mb-3 text-ink-soft">{t('lesson.intro')}</p>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <SelectField
          label={t('lesson.who')}
          placeholder={t('lesson.choose')}
          options={staff.map((s) => ({ value: s.id, label: localName(s) }))}
          value={staffId}
          onChange={(e) => setStaffId(e.target.value)}
        />
        <SelectField
          label={t('lesson.about')}
          options={LESSON_TOPICS.map((k) => ({ value: k, label: t(`lesson.${k}.title`) }))}
          value={topic}
          onChange={(e) => setTopic(e.target.value as LessonTopic)}
        />
        <Button
          disabled={!staffId}
          busy={give.isPending}
          onClick={() =>
            give.mutate(
              { body: { id: newId(), staffId, topic } },
              { onError: (e) => toast('error', errorText(e)) },
            )
          }
        >
          {t('lesson.give')}
        </Button>
      </div>
      <ul className="grid gap-2">
        {lessons.data?.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-2" data-testid="team-lesson">
            <strong>{nameOf(l.staffId)}</strong>
            <span>{t(`lesson.${l.topic}.title`)}</span>
            <span className="text-sm text-ink-soft">
              {format.date(l.givenAt.slice(0, 10))} · {l.givenBy ?? t('lesson.afterMistake')}
            </span>
            <Badge tone={l.readAt ? 'good' : 'warn'}>{t(l.readAt ? 'lesson.read' : 'lesson.unread')}</Badge>
          </li>
        ))}
      </ul>
    </Card>
  )
}
