/**
 * การเรียงลำดับรายวิชาตามมาตรฐานหลักสูตรแกนกลางการศึกษาขั้นพื้นฐาน พ.ศ. 2551 (ศธ.)
 *
 * 1. หมวดหมู่หลัก: รายวิชาพื้นฐาน (หลักที่ 4 = 1) → รายวิชาเพิ่มเติม (หลักที่ 4 = 2) → อื่นๆ
 * 2. กลุ่มสาระการเรียนรู้ 8 กลุ่มสาระ (ทั้งในหมวดพื้นฐานและเพิ่มเติม):
 *    ท (ภาษาไทย) → ค (คณิตศาสตร์) → ว (วิทยาศาสตร์และเทคโนโลยี) →
 *    ส (สังคมศึกษาฯ/ประวัติศาสตร์) → พ (สุขศึกษาและพลศึกษา) →
 *    ศ (ศิลปะ) → ง (การงานอาชีพ) → ภาษาต่างประเทศ (อ, จ, ญ, ก, ฝ, ย, ...)
 * 3. ภายในกลุ่มสาระเดียวกัน (รหัส 6 หลัก):
 *    - ปีที่เรียน (หลักที่ 3): วิชาของชั้นปีปัจจุบันขึ้นก่อน → ชั้นปีอื่น (1–6) → ไม่กำหนดชั้นปี (0)
 *    - เลขลำดับวิชา (หลักที่ 5–6): เรียงจากน้อยไปมาก เช่น 01, 02, 03, ..., 21
 */

export type SubjectOrderInput = {
  code?: string | null
  name?: string | null
  subject_group?: string | null
  type?: string | null
}

const THAI_DIGITS: Record<string, string> = {
  '๐': '0',
  '๑': '1',
  '๒': '2',
  '๓': '3',
  '๔': '4',
  '๕': '5',
  '๖': '6',
  '๗': '7',
  '๘': '8',
  '๙': '9',
}

function normalizeDigits(value: string): string {
  return value.replace(/[๐-๙]/g, ch => THAI_DIGITS[ch] ?? ch)
}

export type ParsedSubjectCode = {
  raw: string
  letter: string
  levelDigit: number | null
  yearDigit: number | null
  typeDigit: number | null
  sequence: number | null
}

export function parseSubjectCode(code?: string | null): ParsedSubjectCode {
  const raw = normalizeDigits(String(code || '').trim())
  const full = raw.match(/^([ก-ฮ])\s*(\d)(\d)(\d)(\d{2})/)
  if (full) {
    return {
      raw,
      letter: full[1],
      levelDigit: Number(full[2]),
      yearDigit: Number(full[3]),
      typeDigit: Number(full[4]),
      sequence: Number(full[5]),
    }
  }
  const partial = raw.match(/^([ก-ฮ])\s*(\d)?(\d)?(\d)?(\d+)?/)
  return {
    raw,
    letter: partial?.[1] || '',
    levelDigit: partial?.[2] !== undefined ? Number(partial[2]) : null,
    yearDigit: partial?.[3] !== undefined ? Number(partial[3]) : null,
    typeDigit: partial?.[4] !== undefined ? Number(partial[4]) : null,
    sequence: partial?.[5] !== undefined ? Number(partial[5]) : null,
  }
}

function parseClassroomLevelTarget(classroomLevel?: string | null): { levelDigit: number; yearDigit: number } | null {
  const text = normalizeDigits(String(classroomLevel || '').trim())
  const primary = text.match(/^ป\.?\s*([1-6])/)
  if (primary) return { levelDigit: 1, yearDigit: Number(primary[1]) }
  const secondary = text.match(/^ม\.?\s*([1-6])/)
  if (secondary) {
    const grade = Number(secondary[1])
    if (grade <= 3) return { levelDigit: 2, yearDigit: grade }
    return { levelDigit: 3, yearDigit: grade - 3 }
  }
  return null
}

const CORE_LETTER_GROUP_RANK: Record<string, number> = {
  'ท': 1, // ภาษาไทย
  'ค': 2, // คณิตศาสตร์
  'ว': 3, // วิทยาศาสตร์และเทคโนโลยี
  'ส': 4, // สังคมศึกษา ศาสนา และวัฒนธรรม (รวมประวัติศาสตร์/หน้าที่พลเมือง)
  'พ': 5, // สุขศึกษาและพลศึกษา
  'ศ': 6, // ศิลปะ
  'ง': 7, // การงานอาชีพ
}

const FOREIGN_LANGUAGE_SUB_RANK: Record<string, number> = {
  'อ': 1, // ภาษาอังกฤษ
  'จ': 2, // ภาษาจีน
  'ญ': 3, // ภาษาญี่ปุ่น
  'ก': 4, // ภาษาเกาหลี
  'ฝ': 5, // ภาษาฝรั่งเศส
  'ย': 6, // ภาษาเยอรมัน
  'ป': 7, // ภาษาสเปน
  'ร': 8, // ภาษารัสเซีย
  'ม': 9, // ภาษามาเลย์ / เมียนมา
  'ข': 10, // ภาษาเขมร
  'ล': 11, // ภาษาลาว
  'ต': 12, // ภาษาต่างประเทศอื่น ๆ
}

function categoryRank(subject: SubjectOrderInput | null | undefined, parsed: ParsedSubjectCode): number {
  if (parsed.typeDigit === 1) return 1
  if (parsed.typeDigit === 2) return 2
  const typeText = String(subject?.type || '').trim()
  if (typeText.includes('เพิ่ม')) return 2
  if (typeText.includes('พื้น') || typeText.includes('หลัก')) return 1
  return 3
}

function groupRankFromText(groupText: string): number | null {
  if (!groupText) return null
  if (groupText.includes('ไทย')) return 1
  if (groupText.includes('คณิต')) return 2
  if (groupText.includes('วิทย')) return 3
  if (groupText.includes('สังคม') || groupText.includes('ประวัติ')) return 4
  if (groupText.includes('สุข')) return 5
  if (groupText.includes('ศิลป')) return 6
  if (groupText.includes('การงาน')) return 7
  if (groupText.includes('ต่างประเทศ') || groupText.includes('อังกฤษ') || groupText.includes('จีน') || groupText.includes('ญี่ปุ่น')) return 8
  return null
}

function learningAreaRank(subject: SubjectOrderInput | null | undefined, parsed: ParsedSubjectCode): [number, number] {
  const letter = parsed.letter
  if (letter && letter in CORE_LETTER_GROUP_RANK) {
    return [CORE_LETTER_GROUP_RANK[letter], 0]
  }
  if (letter && letter in FOREIGN_LANGUAGE_SUB_RANK) {
    return [8, FOREIGN_LANGUAGE_SUB_RANK[letter]]
  }
  const byGroup = groupRankFromText(String(subject?.subject_group || '').trim())
  if (byGroup !== null) {
    return [byGroup, byGroup === 8 ? 50 : 0]
  }
  return [9, 99]
}

function yearOrderTuple(parsed: ParsedSubjectCode, target: { levelDigit: number; yearDigit: number } | null): [number, number, number] {
  const level = parsed.levelDigit
  const year = parsed.yearDigit
  if (year === null) return [3, level ?? 9, 99]

  if (target) {
    if (level === target.levelDigit && year === target.yearDigit) return [0, level, year]
    if (year >= 1 && year <= 6) return [1, level ?? 9, year]
    if (year === 0) return [2, level ?? 9, 99]
    return [3, level ?? 9, year]
  }

  if (year >= 1 && year <= 6) return [1, level ?? 9, year]
  if (year === 0) return [2, level ?? 9, 99]
  return [3, level ?? 9, year]
}

export function compareSubjectsByMoeCurriculum(
  a: SubjectOrderInput | null | undefined,
  b: SubjectOrderInput | null | undefined,
  classroomLevel?: string | null,
): number {
  const parsedA = parseSubjectCode(a?.code)
  const parsedB = parseSubjectCode(b?.code)

  // 1. หมวดหมู่หลัก: พื้นฐาน (1) → เพิ่มเติม (2) → อื่นๆ (3)
  const catDiff = categoryRank(a, parsedA) - categoryRank(b, parsedB)
  if (catDiff !== 0) return catDiff

  // 2. ลำดับกลุ่มสาระการเรียนรู้ 8 กลุ่มสาระ (ทั้งพื้นฐานและเพิ่มเติม)
  const [groupA, langSubA] = learningAreaRank(a, parsedA)
  const [groupB, langSubB] = learningAreaRank(b, parsedB)
  if (groupA !== groupB) return groupA - groupB
  if (langSubA !== langSubB) return langSubA - langSubB

  // 3. ภายในกลุ่มสาระเดียวกัน: ปีที่เรียน (หลักที่ 3) → เลขลำดับวิชา (หลักที่ 5–6)
  const target = parseClassroomLevelTarget(classroomLevel)
  const [yearBucketA, levelA, yearA] = yearOrderTuple(parsedA, target)
  const [yearBucketB, levelB, yearB] = yearOrderTuple(parsedB, target)
  if (yearBucketA !== yearBucketB) return yearBucketA - yearBucketB
  if (levelA !== levelB) return levelA - levelB
  if (yearA !== yearB) return yearA - yearB

  const seqA = parsedA.sequence ?? 999
  const seqB = parsedB.sequence ?? 999
  if (seqA !== seqB) return seqA - seqB

  const codeDiff = parsedA.raw.localeCompare(parsedB.raw, 'th')
  if (codeDiff !== 0) return codeDiff
  return String(a?.name || '').trim().localeCompare(String(b?.name || '').trim(), 'th')
}

export function sortSubjectsByMoeCurriculum<T>(
  items: readonly T[],
  getSubject: (item: T) => SubjectOrderInput | null | undefined,
  classroomLevel?: string | null,
): T[] {
  return items.slice().sort((a, b) => compareSubjectsByMoeCurriculum(getSubject(a), getSubject(b), classroomLevel))
}
