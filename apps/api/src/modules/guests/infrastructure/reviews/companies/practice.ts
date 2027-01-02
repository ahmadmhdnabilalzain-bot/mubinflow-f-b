import type { ReviewCompany, SiteReview } from '../site.ts'

/** What the practice site was told to publish, newest last. Tests read it; nothing leaves the machine. */
export const practiceReplies: { reviewId: string; text: string }[] = []

/** Two made-up reviews, for trying the screens. Not offered on a live system. */
const company: ReviewCompany = {
  id: 'test',
  name: { en: 'Practice reviews', ar: 'تقييمات تجريبية' },
  fields: [],
  abilities: ['read', 'reply'],
  confirmed: false,
  sources: ['This product’s own stand-in'],
  connect(_values, { now }) {
    const day = (ago: number) => new Date(now.getTime() - ago * 86_400_000).toISOString().slice(0, 10)
    const review = (id: string, author: string, rating: number, comment: string): SiteReview => ({
      id,
      author,
      rating,
      comment,
      at: `${day(rating === 5 ? 2 : 1)}T18:00:00.000Z`,
      reply: null,
    })
    return {
      list: async () => [
        review('practice-1', 'Sample Guest', 5, 'Lovely evening, the grill was excellent.'),
        review('practice-2', 'ضيف تجريبي', 2, 'الخدمة بطيئة جداً والطعام وصل بارداً.'),
      ],
      reply: async (reviewId, text) => {
        practiceReplies.push({ reviewId, text })
        if (practiceReplies.length > 100) practiceReplies.shift()
      },
    }
  },
}
export default company
