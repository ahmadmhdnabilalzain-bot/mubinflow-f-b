/** One-minute lessons that follow mistakes. The words of each topic are the product's, in the person's language. */
import { z } from 'zod'
import { endpoint } from '../shared/endpoint.ts'
import { Id, IdParams, IsoDateTime, Ok } from '../shared/fields.ts'

export const LESSON_TOPICS = ['entry', 'offer', 'allergy'] as const
export const LessonTopic = z.enum(LESSON_TOPICS)
export type LessonTopic = z.infer<typeof LessonTopic>

export const Lesson = z.object({
  id: Id,
  staffId: Id,
  topic: LessonTopic,
  /** Empty: a mistake brought it. */
  givenBy: z.string().nullable(),
  givenAt: IsoDateTime,
  readAt: IsoDateTime.nullable(),
})
export type Lesson = z.infer<typeof Lesson>

export const lessonsApi = {
  myLessons: endpoint({
    method: 'GET',
    path: '/people/me/lessons',
    summary: 'My short lessons',
    access: 'people.self',
    response: z.array(Lesson),
  }),
  readLesson: endpoint({
    method: 'POST',
    path: '/people/me/lessons/:id/read',
    summary: 'I have read this lesson',
    access: 'people.self',
    params: IdParams,
    response: Ok,
  }),
  lessons: endpoint({
    method: 'GET',
    path: '/people/lessons',
    summary: 'Lessons given in this branch, and whether they were read',
    access: 'people.manage_tasks',
    scope: 'branch',
    response: z.array(Lesson),
  }),
  giveLesson: endpoint({
    method: 'POST',
    path: '/people/lessons',
    summary: 'Give a person a short lesson',
    access: 'people.manage_tasks',
    scope: 'branch',
    body: z.object({ id: Id, staffId: Id, topic: LessonTopic }),
    response: Ok,
  }),
}
