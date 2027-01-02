/** What the assistant says. It always says first that it is a machine, and how to reach a person. */
export const VOICE = {
  /** Said after the greeting where the venue keeps recordings (Cabinet Resolution 56/2024). */
  recordingAr: 'هذه المكالمة مسجلة.',
  recordingEn: 'This call is recorded.',
  /** Said in both languages before one is chosen. */
  greetingAr:
    'مرحباً بكم في {venue}. معكم مساعد آلي ولست شخصاً. للعربية اضغطوا واحد. وللتحدث مع موظف اضغطوا صفر في أي وقت.',
  greetingEn:
    'Hello, this is {venue}. I am an automated assistant, not a person. For English press 2. Press 0 at any time to speak to a person.',
  ar: {
    what: 'أستطيع حجز طاولة لكم. قولوا «حجز»، أو قولوا «موظف».',
    day: 'لأي يوم؟ قولوا اليوم، أو غداً، أو اسم اليوم.',
    party: 'كم عدد الأشخاص؟',
    time: 'في أي ساعة؟ المتاح مثلاً: {times}.',
    full: 'لا توجد طاولة متاحة في ذلك اليوم. اختاروا يوماً آخر.',
    confirm: 'حجز يوم {date} الساعة {time} لعدد {people}. قولوا نعم أو اضغطوا واحد للتأكيد.',
    booked: 'تم حجز طاولتكم، وستصلكم رسالة بالتأكيد. مع السلامة.',
    gone: 'هذا الموعد لم يعد متاحاً.',
    stopped: 'لم يُحجز شيء. مع السلامة.',
    again: 'لم أفهم جيداً. مرة أخرى من فضلكم.',
    allergy: 'لا أستطيع الإجابة عن أسئلة الحساسية أو مكونات الطعام. سأحولكم إلى موظف.',
    person: 'سأحولكم إلى موظف.',
  },
  en: {
    what: 'I can book you a table. Say "book", or say "person".',
    day: 'For which day? Say today, tomorrow, or a day of the week.',
    party: 'How many people?',
    time: 'At what time? For example: {times}.',
    full: 'There is no free table that day. Please choose another day.',
    confirm: 'A table on {date} at {time} for {people}. Say yes or press 1 to confirm.',
    booked: 'Your table is booked, and you will get a message. Goodbye.',
    gone: 'That time has just been taken.',
    stopped: 'Nothing was booked. Goodbye.',
    again: 'I did not quite understand. Once more, please.',
    allergy: 'I cannot answer questions about allergies or what is in the food. I will pass you to a person.',
    person: 'I will pass you to a person.',
  },
} as const
