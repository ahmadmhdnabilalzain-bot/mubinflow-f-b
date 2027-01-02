/**
 * Whether something a guest wrote is about an allergy. Such words are never acted on by the system: a person reads
 * them. Better one too many than one missed.
 */
export const mentionsAllergy = (text: string): boolean =>
  /allerg|intoleran|coeliac|celiac|anaphyla|epipen|\b(nuts?|peanuts?|gluten|lactose|dairy|sesame|shellfish|prawns?|shrimps?|eggs?|soya?|mustard|celery|sulphites?)\b/i.test(
    text,
  ) ||
  /(حساسي|تحسس|مكسرات|فول سوداني|فستق|جلوتين|غلوتين|لاكتوز|سمسم|محار|روبيان|جمبري|بيض|الحليب|صويا)/.test(text)
