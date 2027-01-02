/** Finding the procedures a question is about, without any model. */

/** Words in nearly every sentence, which say nothing about what is asked. */
const COMMON = new Set(
  'the and for you how what when does with this that are can our من في على إلى عن هذا هذه كيف متى ماذا يتم'.split(
    ' ',
  ),
)

const words = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKC')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((w) => w.length > 2 && !COMMON.has(w))
    // "the" in front of an Arabic word is written as part of it.
    .map((w) => (w.startsWith('ال') && w.length > 4 ? w.slice(2) : w))

export interface Procedure {
  id: string
  title: string
  body: string
}

/** The few that share most words with the question, a word in the title counting for more. */
export function findProcedures<T extends Procedure>(question: string, all: readonly T[], most = 3): T[] {
  const asked = [...new Set(words(question))]
  const hit = (text: readonly string[], w: string) => text.some((t) => t.startsWith(w) || w.startsWith(t))
  return all
    .map((p) => {
      const title = words(p.title)
      const body = words(p.body)
      const score = asked.reduce((sum, w) => sum + (hit(title, w) ? 3 : hit(body, w) ? 1 : 0), 0)
      return { p, score }
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.p.title.localeCompare(b.p.title))
    .slice(0, most)
    .map((s) => s.p)
}
