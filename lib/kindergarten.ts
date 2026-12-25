// Early Childhood Development Assessment (หลักสูตรการศึกษาปฐมวัย พ.ศ. 2560)
// 4 ด้านพัฒนาการ · 12 มาตรฐานคุณลักษณะที่พึงประสงค์ · ระดับคุณภาพ 3 ระดับ (3=ดี, 2=พอใช้, 1=ควรเสริม)

export type KindergartenDomainId = 'physical' | 'emotional' | 'social' | 'cognitive'

export type KindergartenLevelScore = 1 | 2 | 3

export type KindergartenStandard = {
  key: string
  number: number
  domain: KindergartenDomainId
  title: string
  shortTitle: string
}

export type KindergartenDomain = {
  id: KindergartenDomainId
  label: string
  shortLabel: string
  color: string
}

export const KINDERGARTEN_DOMAINS: readonly KindergartenDomain[] = [
  { id: 'physical', label: 'พัฒนาการด้านร่างกาย', shortLabel: 'ด้านร่างกาย', color: '#0f766e' },
  { id: 'emotional', label: 'พัฒนาการด้านอารมณ์ จิตใจ', shortLabel: 'ด้านอารมณ์-จิตใจ', color: '#b45309' },
  { id: 'social', label: 'พัฒนาการด้านสังคม', shortLabel: 'ด้านสังคม', color: '#245ed4' },
  { id: 'cognitive', label: 'พัฒนาการด้านสติปัญญา', shortLabel: 'ด้านสติปัญญา', color: '#7c3aed' },
] as const

export const KINDERGARTEN_STANDARDS: readonly KindergartenStandard[] = [
  {
    key: 's1',
    number: 1,
    domain: 'physical',
    title: 'ร่างกายเจริญเติบโตตามวัยและมีสุขนิสัยที่ดี',
    shortTitle: 'มฐ.1 สุขนิสัย',
  },
  {
    key: 's2',
    number: 2,
    domain: 'physical',
    title: 'กล้ามเนื้อใหญ่และกล้ามเนื้อเล็กแข็งแรง ใช้ได้อย่างคล่องแคล่วและประสานสัมพันธ์กัน',
    shortTitle: 'มฐ.2 กล้ามเนื้อ',
  },
  {
    key: 's3',
    number: 3,
    domain: 'emotional',
    title: 'มีสุขภาพจิตดีและมีความสุข',
    shortTitle: 'มฐ.3 สุขภาพจิต',
  },
  {
    key: 's4',
    number: 4,
    domain: 'emotional',
    title: 'ชื่นชมและแสดงออกทางศิลปะ ดนตรี และการเคลื่อนไหว',
    shortTitle: 'มฐ.4 ศิลปะ/ดนตรี',
  },
  {
    key: 's5',
    number: 5,
    domain: 'emotional',
    title: 'มีคุณธรรม จริยธรรม และมีจิตใจที่ดีงาม',
    shortTitle: 'มฐ.5 คุณธรรม',
  },
  {
    key: 's6',
    number: 6,
    domain: 'social',
    title: 'มีทักษะชีวิตและปฏิบัติตนตามหลักปรัชญาของเศรษฐกิจพอเพียง',
    shortTitle: 'มฐ.6 ทักษะชีวิต',
  },
  {
    key: 's7',
    number: 7,
    domain: 'social',
    title: 'รักธรรมชาติ สิ่งแวดล้อม วัฒนธรรม และความเป็นไทย',
    shortTitle: 'มฐ.7 ความเป็นไทย',
  },
  {
    key: 's8',
    number: 8,
    domain: 'social',
    title: 'อยู่ร่วมกับผู้อื่นได้อย่างมีความสุขและปฏิบัติตนเป็นสมาชิกที่ดีของสังคม',
    shortTitle: 'มฐ.8 อยู่ร่วมกับผู้อื่น',
  },
  {
    key: 's9',
    number: 9,
    domain: 'cognitive',
    title: 'ใช้ภาษาสื่อสารได้เหมาะสมกับวัย',
    shortTitle: 'มฐ.9 ภาษาสื่อสาร',
  },
  {
    key: 's10',
    number: 10,
    domain: 'cognitive',
    title: 'มีความสามารถในการคิดที่เป็นพื้นฐานในการเรียนรู้',
    shortTitle: 'มฐ.10 การคิด',
  },
  {
    key: 's11',
    number: 11,
    domain: 'cognitive',
    title: 'มีจินตนาการและความคิดสร้างสรรค์',
    shortTitle: 'มฐ.11 สร้างสรรค์',
  },
  {
    key: 's12',
    number: 12,
    domain: 'cognitive',
    title: 'มีเจตคติที่ดีต่อการเรียนรู้ และมีความสามารถในการแสวงหาความรู้ได้เหมาะสมกับวัย',
    shortTitle: 'มฐ.12 ใฝ่เรียนรู้',
  },
] as const

export const KINDERGARTEN_STANDARD_KEYS = KINDERGARTEN_STANDARDS.map(s => s.key)

export const KINDERGARTEN_LEVEL_OPTIONS: ReadonlyArray<{
  value: KindergartenLevelScore
  label: string
  shortLabel: string
  meaning: string
}> = [
  { value: 3, label: '3 - ดี', shortLabel: 'ดี', meaning: 'พัฒนาการสมวัย ทำได้ด้วยตนเองสม่ำเสมอ' },
  { value: 2, label: '2 - พอใช้', shortLabel: 'พอใช้', meaning: 'กำลังพัฒนา ทำได้เมื่อมีผู้ชี้แนะบ้าง' },
  { value: 1, label: '1 - ควรเสริม', shortLabel: 'ควรเสริม', meaning: 'ควรได้รับการส่งเสริมและดูแลอย่างใกล้ชิด' },
]

export type KindergartenEvaluationRecord = {
  student_id: string
  term: 1 | 2
  scores: Record<string, KindergartenLevelScore | null>
  weight_kg: number | null
  height_cm: number | null
  days_present: number | null
  days_total: number | null
  teacher_note: string
}

export function isKindergartenClassLevel(level: string | null | undefined): boolean {
  const text = (level || '').trim()
  if (!text) return false
  return /^(อ\.?\s*[1-3]|อนุบาล)/i.test(text)
}

export function normalizeKindergartenScores(raw: unknown): Record<string, KindergartenLevelScore | null> {
  const out: Record<string, KindergartenLevelScore | null> = {}
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  for (const key of KINDERGARTEN_STANDARD_KEYS) {
    const num = Number(src[key])
    out[key] = num === 1 || num === 2 || num === 3 ? (num as KindergartenLevelScore) : null
  }
  return out
}

export function kindergartenLevelFromAverage(avg: number | null): {
  level: KindergartenLevelScore | null
  label: string
} {
  if (avg === null || !Number.isFinite(avg)) return { level: null, label: '-' }
  if (avg >= 2.5) return { level: 3, label: 'ดี' }
  if (avg >= 1.5) return { level: 2, label: 'พอใช้' }
  return { level: 1, label: 'ควรเสริม' }
}

export function summarizeKindergartenStudent(scores: Record<string, KindergartenLevelScore | null>) {
  const byDomain = KINDERGARTEN_DOMAINS.map(domain => {
    const standards = KINDERGARTEN_STANDARDS.filter(s => s.domain === domain.id)
    const values = standards
      .map(s => scores[s.key])
      .filter((v): v is KindergartenLevelScore => v === 1 || v === 2 || v === 3)
    const average = values.length > 0
      ? Math.round((values.reduce((sum, v) => sum + v, 0) / values.length) * 100) / 100
      : null
    const verdict = kindergartenLevelFromAverage(average)
    return {
      domain,
      answered: values.length,
      total: standards.length,
      average,
      level: verdict.level,
      label: verdict.label,
    }
  })

  const allValues = KINDERGARTEN_STANDARD_KEYS
    .map(key => scores[key])
    .filter((v): v is KindergartenLevelScore => v === 1 || v === 2 || v === 3)
  const overallAverage = allValues.length > 0
    ? Math.round((allValues.reduce((sum, v) => sum + v, 0) / allValues.length) * 100) / 100
    : null
  const overallVerdict = kindergartenLevelFromAverage(overallAverage)

  return {
    byDomain,
    answeredCount: allValues.length,
    totalCount: KINDERGARTEN_STANDARDS.length,
    isComplete: allValues.length === KINDERGARTEN_STANDARDS.length,
    overallAverage,
    overallLevel: overallVerdict.level,
    overallLabel: overallVerdict.label,
  }
}

export function kindergartenLevelText(value: KindergartenLevelScore | null | undefined): string {
  if (value === 3) return 'ดี (3)'
  if (value === 2) return 'พอใช้ (2)'
  if (value === 1) return 'ควรเสริม (1)'
  return '-'
}

export function formatKindergartenClassroomLabel(level: string, room: number): string {
  const m = level.trim().match(/^(?:อนุบาล|อ\.?)\s*([1-3])$/)
  if (m) return `ชั้นอนุบาลปีที่ ${m[1]} ห้อง ${room}`
  return `${level}/${room}`
}
