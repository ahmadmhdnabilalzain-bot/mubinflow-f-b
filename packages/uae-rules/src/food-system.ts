/** The food safety system around the checks: HACCP, camera flags, ratings and recalls. Research 02 §3. */
import type { Emirate } from '@mubinflow/contracts'
import type { Text } from './licences.ts'
import type { Confidence } from './rule.ts'
import { COOLING, OUT_OF_CONTROL } from './safety.ts'

const t = (en: string, ar: string): Text => ({ en, ar })

export const HAZARD_KINDS = ['biological', 'chemical', 'physical', 'allergen'] as const
export type HazardKind = (typeof HAZARD_KINDS)[number]

export interface HaccpStarter {
  step: Text
  hazardKind: HazardKind
  hazard: Text
  control: Text
  isCcp: boolean
  criticalLimit: Text
  monitoring: Text
  correctiveAction: Text
}

const degrees = (tenth: number) => `${tenth / 10}°C`
const hours = (minutes: number) => minutes / 60

/**
 * The common steps of a kitchen, offered to start a plan with. The owner judges how likely and how serious each
 * hazard is, and changes what does not fit: a plan copied without looking is no plan.
 */
export function haccpStarter(limits: {
  chilledMaxTenthC: number
  cookedMinTenthC: number
  hotMinTenthC: number
}): readonly HaccpStarter[] {
  const cold = degrees(limits.chilledMaxTenthC)
  const cooked = degrees(limits.cookedMinTenthC)
  const hot = degrees(limits.hotMinTenthC)
  const cool = degrees(COOLING.stage.maxTenthC)
  const end = degrees(COOLING.end.maxTenthC)
  return [
    {
      step: t('Receiving goods', 'استلام البضائع'),
      hazardKind: 'biological',
      hazard: t('Bacteria grow in food that arrives warm', 'تكاثر البكتيريا في طعام يصل دافئاً'),
      control: t('Check temperature, date and packing', 'فحص الحرارة والتاريخ والتغليف'),
      isCcp: true,
      criticalLimit: t(`Chilled ${cold} or colder`, `المبرد ${cold} أو أبرد`),
      monitoring: t('Every delivery, at the door', 'كل توريد عند الباب'),
      correctiveAction: t('Refuse the delivery', 'رفض التوريد'),
    },
    {
      step: t('Cold storage', 'التخزين المبرد'),
      hazardKind: 'biological',
      hazard: t('Bacteria grow in a warm fridge', 'تكاثر البكتيريا في ثلاجة دافئة'),
      control: t('Fridges kept cold, doors closed', 'إبقاء الثلاجات باردة وأبوابها مغلقة'),
      isCcp: true,
      criticalLimit: t(`${cold} or colder`, `${cold} أو أبرد`),
      monitoring: t('Read every unit on its schedule', 'قراءة كل وحدة حسب جدولها'),
      correctiveAction: t('Move the food, call the technician', 'نقل الطعام واستدعاء الفني'),
    },
    {
      step: t('Preparation', 'التحضير'),
      hazardKind: 'allergen',
      hazard: t(
        'An allergen gets into a dish that should not have it',
        'انتقال مسبب حساسية إلى طبق لا يحتويه',
      ),
      control: t('Separate boards and utensils, clean between', 'ألواح وأدوات منفصلة وتنظيف بينها'),
      isCcp: false,
      criticalLimit: t('', ''),
      monitoring: t('Daily allergen check', 'فحص يومي لمسببات الحساسية'),
      correctiveAction: t('Discard the dish and clean', 'التخلص من الطبق والتنظيف'),
    },
    {
      step: t('Cooking', 'الطهي'),
      hazardKind: 'biological',
      hazard: t('Bacteria survive in undercooked food', 'بقاء البكتيريا في طعام غير مطهو جيداً'),
      control: t('Cook through', 'الطهي التام'),
      isCcp: true,
      criticalLimit: t(`Core ${cooked} or hotter`, `حرارة القلب ${cooked} أو أعلى`),
      monitoring: t('Probe the core', 'قياس حرارة القلب بالمسبار'),
      correctiveAction: t('Cook longer', 'إطالة الطهي'),
    },
    {
      step: t('Cooling', 'التبريد'),
      hazardKind: 'biological',
      hazard: t('Spores grow while food cools slowly', 'تكاثر الأبواغ أثناء التبريد البطيء'),
      control: t('Small portions, blast chiller or ice bath', 'كميات صغيرة مع تبريد سريع أو حمام ثلج'),
      isCcp: true,
      criticalLimit: t(
        `To ${cool} in ${hours(COOLING.stage.withinMinutes)} h, to ${end} in ${hours(COOLING.end.withinMinutes)} h from the start`,
        `إلى ${cool} خلال ${hours(COOLING.stage.withinMinutes)} ساعة، وإلى ${end} خلال ${hours(COOLING.end.withinMinutes)} ساعات من البداية`,
      ),
      monitoring: t('Time and probe each batch', 'توقيت وقياس كل دفعة'),
      correctiveAction: t('Throw the batch away', 'التخلص من الدفعة'),
    },
    {
      step: t('Hot holding', 'الحفظ الساخن'),
      hazardKind: 'biological',
      hazard: t('Bacteria grow in food kept warm, not hot', 'تكاثر البكتيريا في طعام دافئ غير ساخن'),
      control: t('Keep hot until served', 'الإبقاء ساخناً حتى التقديم'),
      isCcp: true,
      criticalLimit: t(
        `${hot} or hotter; below it at most ${hours(OUT_OF_CONTROL.hot.withinMinutes)} h`,
        `${hot} أو أعلى، ودونها ساعتان على الأكثر`,
      ),
      monitoring: t('Probe every hour', 'قياس كل ساعة'),
      correctiveAction: t('Reheat once or throw away', 'إعادة التسخين مرة واحدة أو التخلص منه'),
    },
    {
      step: t('Serving', 'التقديم'),
      hazardKind: 'physical',
      hazard: t('A piece of glass, metal or plastic in the food', 'قطعة زجاج أو معدن أو بلاستيك في الطعام'),
      control: t('Look at the plate before it leaves', 'فحص الطبق قبل خروجه'),
      isCcp: false,
      criticalLimit: t('', ''),
      monitoring: t('At the pass', 'عند نافذة التسليم'),
      correctiveAction: t('Remake the dish and record it', 'إعادة تحضير الطبق وتسجيل ذلك'),
    },
  ]
}

/**
 * Dubai's Transparent Kitchen cameras: about this many flags in one day bring an inspector. Reported by the
 * press, not in the official release, so each branch can change the figure it is warned at.
 */
export const CAMERA_FLAGS = {
  inADay: 3,
  emirates: ['DXB'] as readonly Emirate[],
  validFrom: '2027-01-01',
  source: 'Gulf News on DM Transparent Kitchen (research 02, §3 FS12)',
  confidence: 'reported' as Confidence,
}

/** Abu Dhabi's Zadna rating has four levels, shown with a QR code. */
export const ZADNA = {
  levels: 4,
  emirates: ['AUH'] as readonly Emirate[],
  validFrom: '2023-01-01',
  source: 'ADAFSA Zadna (research 02, §3 FS9). The names of the levels were not found',
  confidence: 'official' as Confidence,
}

/** Who is told about unsafe food. Federal Law 10/2015, Art. 9. */
export const RECALL_AUTHORITY: Record<Emirate, Text> = {
  AUH: t('ADAFSA', 'هيئة أبوظبي للزراعة والسلامة الغذائية'),
  DXB: t('Dubai Municipality', 'بلدية دبي'),
  SHJ: t('Sharjah Municipality', 'بلدية الشارقة'),
  AJM: t('Ajman Municipality', 'بلدية عجمان'),
  UAQ: t('Umm Al Quwain Municipality', 'بلدية أم القيوين'),
  RAK: t('Ras Al Khaimah Municipality', 'بلدية رأس الخيمة'),
  FUJ: t('Fujairah Municipality', 'بلدية الفجيرة'),
}
