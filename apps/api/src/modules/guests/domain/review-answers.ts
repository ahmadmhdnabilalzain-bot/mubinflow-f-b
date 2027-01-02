/**
 * The answer that stands ready under a review, in the language it was written in. A person reads it, changes it if they
 * like, and approves it: nothing is published by itself. It promises nothing and says nothing about the food.
 */
export function preparedAnswer(review: { rating: number; comment: string | null }, venue: string): string {
  const arabic = /\p{Script=Arabic}/u.test(review.comment ?? '')
  if (arabic) {
    return review.rating >= 4
      ? `شكراً جزيلاً على تقييمكم وكلماتكم الطيبة. يسعدنا أن نستقبلكم مجدداً. فريق ${venue}`
      : `شكراً على صراحتكم، ونأسف أن زيارتكم لم تكن كما ينبغي. نودّ أن نسمع منكم أكثر، فتفضّلوا بالتواصل معنا مباشرة. فريق ${venue}`
  }
  return review.rating >= 4
    ? `Thank you for your review and kind words. We look forward to seeing you again. The team at ${venue}`
    : `Thank you for telling us, and we are sorry your visit was not as it should have been. Please contact us directly so that we can hear more. The team at ${venue}`
}
