import { jsPDF } from 'jspdf'
import { isSecondaryClassLevel } from '@/lib/class-level'
import { parseSubjectCode, sortSubjectsByMoeCurriculum } from '@/lib/subject-order'
import { drawSecondaryPp6 } from '@/lib/jspdf-secondary-pp6'
import type {
  ReportClassroom,
  ReportPayload,
  ReportScore,
  ReportStudent,
  ReportSubject,
} from '@/app/(shell)/reports/actions'
import { expandEducationAreaOffice } from '@/lib/education-area-office'
import { applyThaiFonts, loadImageDataUrl } from '@/lib/jspdf-thai-font'
import {
  DEFAULT_PP6_SECTION_LAYOUT,
  type Pp6SectionLayout,
} from '@/lib/pp6-print-layout'
import { READING_SCORE_KEYS } from '@/lib/reading-table-layout'
import {
  directorActingPositionLine,
  directorDisplayName,
  directorSchoolLine,
  viceDirectorDisplayName,
  viceDirectorPositionLine,
} from '@/lib/school-director'

const PAGE_W = 210
const PX_TO_MM = 25.4 / 96

const BORDER: [number, number, number] = [17, 24, 39]
/** ตรงกับ CSS `.pp6-muted-cell { background: #D9D9D9 }` */
const MUTED_BG: [number, number, number] = [217, 217, 217]
const TEXT: [number, number, number] = [17, 24, 39]

const CHARACTER_KEYS = Array.from({ length: 8 }, (_, i) => `trait${i + 1}_score`)
const READING_KEYS = [...READING_SCORE_KEYS]
const ACTIVITY_KEYS = ['guidance_result', 'scout_result', 'club_result', 'public_service_result'] as const
const ACTIVITY_LABELS = ['แนะแนว', 'ลูกเสือ/เนตรนารี/ยุวกาชาติ', 'ชุมนุม', 'จิตอาสา']
const ACTIVITY_HOURS_FALLBACK = [40, 40, 30, 10]

const SCORE_COLS_MM = [7, 15, 45.5, 13.5, 12, 9, 8, 9, 8, 9, 8] as const
const SCORE_COLS_ANNUAL_MM = [7, 15, 49, 13.5, 11.5, 15, 15, 9.5, 8.5] as const

export type Pp6PdfOptions = {
  data: ReportPayload
  term: 0 | 1 | 2
  individual?: boolean
  selectedStudentId?: string
  ranked?: boolean
  showGrade?: boolean
  showHours?: boolean
  showViceDirector?: boolean
  layout?: Pp6SectionLayout
  fileName?: string
}

export type Pp6PdfBuildOptions = {
  loadImage?: typeof loadImageDataUrl
  /** ใช้ doc ที่สร้างไว้แล้ว (เช่น ฝั่งเซิร์ฟเวอร์ติดตั้งฟอนต์จากดิสก์แล้ว) */
  doc?: jsPDF
  skipApplyFonts?: boolean
}

function px(n: number) {
  return Math.max(0, n) * PX_TO_MM
}

function ptFromCssPx(pxValue: number) {
  return Math.max(0, pxValue) * 0.75
}

function formatPp6Number(value: number | null | undefined, digits = 0) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return ''
  if (digits <= 0) return String(Number(value))
  return Number(value).toFixed(digits).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1')
}

function studentName(student: ReportStudent) {
  return `${student.prefix || ''}${student.first_name} ${student.last_name}`.trim()
}

function classLabel(classroom: ReportClassroom | null) {
  return classroom ? `${classroom.level}/${classroom.room}` : '-'
}

function termTitle(term: 1 | 2 | 0) {
  if (term === 1) return 'ภาคเรียนที่ 1'
  if (term === 2) return 'ภาคเรียนที่ 2'
  return 'ทั้งปีการศึกษา'
}

function scoreForTerm(data: ReportPayload, studentId: string, classSubjectId: string, term: 1 | 2) {
  return data.scores.find(s => s.student_id === studentId && s.class_subject_id === classSubjectId && s.term === term) || null
}

function scoreFor(data: ReportPayload, studentId: string, classSubjectId: string) {
  return data.scores.find(s => s.student_id === studentId && s.class_subject_id === classSubjectId) || null
}

function numericGrade(score: ReportScore | null) {
  if (!score || score.grade === null || score.grade === undefined) return null
  return Number.isFinite(Number(score.grade)) ? Number(score.grade) : null
}

function hasGradeOrSpecialResult(score: ReportScore | null) {
  if (!score) return false
  if (score.result && score.result !== 'เรียน') return true
  return score.grade !== null && score.grade !== undefined && Number.isFinite(Number(score.grade))
}

function finalScoreForSubject(data: ReportPayload, studentId: string, classSubjectId: string) {
  const term2 = scoreForTerm(data, studentId, classSubjectId, 2)
  if (hasGradeOrSpecialResult(term2)) return term2
  const term1 = scoreForTerm(data, studentId, classSubjectId, 1)
  if (hasGradeOrSpecialResult(term1)) return term1
  return term2 || term1 || scoreFor(data, studentId, classSubjectId)
}

function pp6SubjectType(subject: ReportSubject) {
  const explicit = String(subject.subject.type || '').trim().toLowerCase()
  if (/เพิ่มเติม|elective|เลือก/.test(explicit)) return 'เพิ่มเติม'
  if (/พื้นฐาน|หลัก|basic|core/.test(explicit)) return 'พื้นฐาน'
  const parsed = parseSubjectCode(subject.subject.code)
  if (parsed.typeDigit === 2) return 'เพิ่มเติม'
  if (parsed.typeDigit === 1) return 'พื้นฐาน'
  const text = `${subject.subject.subject_group || ''} ${subject.subject.name || ''}`.toLowerCase()
  return /เพิ่มเติม|elective|เลือก/.test(text) ? 'เพิ่มเติม' : 'พื้นฐาน'
}

function pp6SubjectWeight(subject: ReportSubject) {
  const credits = Number(subject.subject.credits || 0)
  return credits > 0 ? credits : 1
}

function pp6SubjectHours(subject: ReportSubject) {
  const hours = Number(subject.subject.hours_per_year || 0)
  if (hours > 0) return hours
  const credits = Number(subject.subject.credits || 0)
  return credits > 0 ? Math.round(credits * 40) : 40
}

function pp6SubjectDisplayUnit(subject: ReportSubject, showHours: boolean) {
  return showHours ? pp6SubjectHours(subject) : pp6SubjectWeight(subject)
}

function pp6ActiveActivities(data: ReportPayload) {
  const active = (data.activitySettings || [])
    .filter(item => item.is_active)
    .sort((a, b) => a.sort_order - b.sort_order)
  if (active.length > 0) return active
  return ACTIVITY_KEYS.map((field_key, index) => ({
    field_key,
    label: ACTIVITY_LABELS[index],
    short_label: ACTIVITY_LABELS[index],
    sort_order: index + 1,
    is_active: true,
    hours_per_year: ACTIVITY_HOURS_FALLBACK[index] ?? 0,
  }))
}

function pp6ActivityResult(activityRow: Record<string, unknown> | null, fieldKey: string): string {
  if (!activityRow) return '-'
  const direct = activityRow[fieldKey]
  if (direct !== undefined && direct !== null && String(direct).trim() !== '') return String(direct)
  const custom = activityRow.custom_results
  if (custom && typeof custom === 'object') {
    const val = (custom as Record<string, unknown>)[fieldKey]
    if (val !== undefined && val !== null && String(val).trim() !== '') return String(val)
  }
  return '-'
}

function pp6ActivityOverall(activityRow: Record<string, unknown> | null, activeActivities: Array<{ field_key: string }>): string {
  if (!activityRow) return '-'
  if (activeActivities.length > 0) {
    const values = activeActivities
      .map(act => pp6ActivityResult(activityRow, act.field_key))
      .filter(val => val !== '-')
    if (values.length === activeActivities.length) {
      return values.every(val => val === 'ผ่าน') ? 'ผ่าน' : 'ไม่ผ่าน'
    }
    if (values.some(val => val === 'ไม่ผ่าน')) return 'ไม่ผ่าน'
  }
  return String(activityRow.overall_result || '-')
}

function pp6TermScore(data: ReportPayload, studentId: string, subjectId: string, term: 1 | 2) {
  const score = scoreForTerm(data, studentId, subjectId, term)
  return { total: score?.term_total ?? null, grade: numericGrade(score) }
}

function pp6AnnualScore(data: ReportPayload, studentId: string, subjectId: string) {
  const term2 = scoreForTerm(data, studentId, subjectId, 2)
  const term1 = scoreForTerm(data, studentId, subjectId, 1)
  const fallback = finalScoreForSubject(data, studentId, subjectId)
  const summed = term1?.term_total != null && term2?.term_total != null
    ? Math.round((Number(term1.term_total) + Number(term2.term_total)) * 100) / 100
    : null
  return {
    total: term2?.year_total ?? fallback?.year_total ?? summed ?? term2?.term_total ?? term1?.term_total ?? null,
    grade: numericGrade(term2 || fallback || term1),
  }
}

function studentGpa(data: ReportPayload, studentId: string, subjects: ReportSubject[]) {
  let weighted = 0
  let weightTotal = 0
  for (const subject of subjects) {
    const grade = numericGrade(finalScoreForSubject(data, studentId, subject.class_subject_id))
    if (grade === null) continue
    const weight = Number(subject.subject.credits || 0) > 0 ? Number(subject.subject.credits) : 1
    weighted += grade * weight
    weightTotal += weight
  }
  return weightTotal > 0 ? weighted / weightTotal : null
}

function pp6StudentTermScoreTotal(data: ReportPayload, studentId: string, subjects: ReportSubject[], term: 1 | 2) {
  let total = 0
  let hasAny = false
  for (const subject of subjects) {
    const termScore = pp6TermScore(data, studentId, subject.class_subject_id, term)
    if (termScore.total === null || !Number.isFinite(Number(termScore.total))) continue
    total += Number(termScore.total)
    hasAny = true
  }
  return hasAny ? total : null
}

function pp6StudentAnnualScoreTotal(data: ReportPayload, studentId: string, subjects: ReportSubject[]) {
  let total = 0
  let hasAny = false
  for (const subject of subjects) {
    const annual = pp6AnnualScore(data, studentId, subject.class_subject_id)
    if (annual.total === null || !Number.isFinite(Number(annual.total))) continue
    total += Number(annual.total)
    hasAny = true
  }
  return hasAny ? total : null
}

function buildPp6RankMap(data: ReportPayload, subjects: ReportSubject[], term: 1 | 2 | 0) {
  if (term === 1) {
    const ranked = [...data.students]
      .map(student => ({ student, scoreTotal: pp6StudentTermScoreTotal(data, student.id, subjects, 1) }))
      .filter(item => item.scoreTotal !== null)
      .sort((a, b) => (b.scoreTotal ?? -1) - (a.scoreTotal ?? -1))
    const rankMap = new Map<string, number>()
    ranked.forEach((item, index) => {
      if (index > 0 && ranked[index - 1].scoreTotal === item.scoreTotal) {
        rankMap.set(item.student.id, rankMap.get(ranked[index - 1].student.id)!)
        return
      }
      rankMap.set(item.student.id, index + 1)
    })
    return rankMap
  }

  const ranked = [...data.students]
    .map(student => ({
      student,
      gpa: studentGpa(data, student.id, subjects),
      scoreTotal: pp6StudentAnnualScoreTotal(data, student.id, subjects),
    }))
    .filter(item => item.gpa !== null)
    .sort((a, b) => {
      const gpaDiff = (b.gpa ?? -1) - (a.gpa ?? -1)
      if (gpaDiff !== 0) return gpaDiff
      return (b.scoreTotal ?? -1) - (a.scoreTotal ?? -1)
    })

  const rankMap = new Map<string, number>()
  ranked.forEach((item, index) => {
    if (index > 0) {
      const prev = ranked[index - 1]
      if (prev.gpa === item.gpa && prev.scoreTotal === item.scoreTotal) {
        rankMap.set(item.student.id, rankMap.get(prev.student.id)!)
        return
      }
    }
    rankMap.set(item.student.id, index + 1)
  })
  return rankMap
}

function rowFor(rows: Record<string, string | number | null>[], studentId: string) {
  return rows.find(row => row.student_id === studentId) || null
}

function rowForTerm(rows: Record<string, string | number | null>[], studentId: string, term: 1 | 2 | 0) {
  const studentRows = rows.filter(row => row.student_id === studentId)
  if (term !== 0) return studentRows.find(row => Number(row.term) === term) || studentRows[0] || null
  return studentRows.find(row => Number(row.term) === 2)
    || studentRows.find(row => Number(row.term) === 1)
    || studentRows[0]
    || null
}

function averageScore(row: Record<string, string | number | null> | null, keys: string[]) {
  if (!row) return null
  const values = keys.map(key => Number(row[key] ?? 0))
  if (values.length === 0) return null
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function levelFromAverage(value: number | null) {
  if (value === null) return '-'
  if (value >= 2.5) return 'ดีเยี่ยม'
  if (value >= 2) return 'ดี'
  if (value >= 1) return 'ผ่าน'
  return 'ไม่ผ่าน'
}

function schoolOfficeLine(data: ReportPayload) {
  const raw = data.school?.area_office
    || data.school?.department
    || [data.school?.district, data.school?.province].filter(Boolean).join(' ')
    || '-'
  if (raw === '-') return raw
  return expandEducationAreaOffice(raw)
}

function homeroomTeacherNames(classroom: ReportClassroom | null | undefined) {
  return [classroom?.homeroom_teacher_name, classroom?.homeroom_teacher2_name].filter(Boolean) as string[]
}

function homeroomTeacherLine(classroom: ReportClassroom | null | undefined) {
  return homeroomTeacherNames(classroom).join(' / ') || '-'
}

function pp6LevelDigit(classroom: ReportClassroom | null | undefined) {
  const match = classroom?.level?.match(/\d+/)
  return match?.[0] || ''
}

function pp6ActivityCode(data: ReportPayload, index: number) {
  const level = pp6LevelDigit(data.classroom) || '1'
  return `ก${level}29${String(index + 1).padStart(2, '0')}`
}

function setStroke(doc: jsPDF, rgb: [number, number, number], width = 0.35) {
  doc.setDrawColor(...rgb)
  doc.setLineWidth(width)
}

function setFill(doc: jsPDF, rgb: [number, number, number]) {
  doc.setFillColor(...rgb)
}

function setText(doc: jsPDF, rgb: [number, number, number] = TEXT) {
  doc.setTextColor(...rgb)
}

function fitText(doc: jsPDF, text: string, maxW: number) {
  const raw = text || ''
  if (!raw) return ''
  if (doc.getTextWidth(raw) <= maxW) return raw
  let out = raw
  while (out.length > 1 && doc.getTextWidth(`${out}…`) > maxW) out = out.slice(0, -1)
  return `${out}…`
}

function drawCell(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
  opts?: {
    align?: 'left' | 'center' | 'right'
    bold?: boolean
    fontSize?: number
    fill?: [number, number, number]
    muted?: boolean
    /** ไม่ตัดข้อความด้วย … — ใช้เมื่อต้องการแสดงเต็มหรือครอบเอง */
    noFit?: boolean
    textNudgeMm?: number
    borderWidthMm?: number
  },
) {
  const align = opts?.align || 'center'
  const fontSize = opts?.fontSize ?? 10
  if (opts?.fill) {
    setFill(doc, opts.fill)
    doc.rect(x, y, w, h, 'F')
  } else if (opts?.muted) {
    setFill(doc, MUTED_BG)
    doc.rect(x, y, w, h, 'F')
  }
  setStroke(doc, BORDER, opts?.borderWidthMm ?? 0.3)
  doc.rect(x, y, w, h, 'S')
  setText(doc)
  doc.setFont('THSarabunNew', opts?.bold ? 'bold' : 'normal')
  doc.setFontSize(fontSize)
  const pad = 0.8
  const maxW = Math.max(1, w - pad * 2)
  // กลางแนวตั้ง + nudge จาก layout (ค่าลบ = ขึ้น)
  const nudge = opts?.textNudgeMm ?? -0.85
  const rawLines = (text || '').split('\n')
  if (rawLines.length > 1) {
    const lines = rawLines.map(line => (opts?.noFit ? line : fitText(doc, line, maxW)))
    const lineStep = Math.min(h / (lines.length + 0.4), fontSize * 0.42)
    const startY = y + h / 2 - ((lines.length - 1) * lineStep) / 2 + nudge * 0.5
    lines.forEach((line, idx) => {
      const ly = startY + idx * lineStep
      if (align === 'left') doc.text(line, x + pad, ly, { baseline: 'middle' })
      else if (align === 'right') doc.text(line, x + w - pad, ly, { baseline: 'middle', align: 'right' })
      else doc.text(line, x + w / 2, ly, { baseline: 'middle', align: 'center' })
    })
    return
  }
  const label = opts?.noFit ? (text || '') : fitText(doc, text, maxW)
  const textY = y + h / 2 + nudge
  if (align === 'left') doc.text(label, x + pad, textY, { baseline: 'middle' })
  else if (align === 'right') doc.text(label, x + w - pad, textY, { baseline: 'middle', align: 'right' })
  else doc.text(label, x + w / 2, textY, { baseline: 'middle', align: 'center' })
}

/** ช่องป้ายซ้ายยาว — ย่อฟอนต์ให้ครบ ไม่ตัดคำขึ้นต้น */
function drawLabelValueRow(
  doc: jsPDF,
  x: number,
  y: number,
  totalW: number,
  h: number,
  label: string,
  value: string,
  opts: {
    fontSize: number
    muted?: boolean
    header?: boolean
    textNudgeMm?: number
    borderWidthMm?: number
    valueColWidthMm?: number
  },
) {
  if (opts.header) {
    drawCell(doc, x, y, totalW, h, label, {
      bold: true,
      fontSize: opts.fontSize,
      noFit: true,
      textNudgeMm: opts.textNudgeMm,
      borderWidthMm: opts.borderWidthMm,
    })
    return
  }
  const valueW = opts.valueColWidthMm ?? 20
  const labelW = Math.max(24, totalW - valueW)
  doc.setFont('THSarabunNew', 'normal')
  doc.setFontSize(opts.fontSize)
  let fontSize = opts.fontSize
  const maxLabelW = labelW - 1.6
  while (fontSize > 8 && doc.getTextWidth(label) > maxLabelW) {
    fontSize -= 0.4
    doc.setFontSize(fontSize)
  }
  drawCell(doc, x, y, labelW, h, label, {
    align: 'left',
    fontSize,
    noFit: true,
    textNudgeMm: opts.textNudgeMm,
    borderWidthMm: opts.borderWidthMm,
  })
  drawCell(doc, x + labelW, y, valueW, h, value, {
    fontSize: opts.fontSize,
    bold: true,
    muted: opts.muted,
    noFit: true,
    textNudgeMm: opts.textNudgeMm,
    borderWidthMm: opts.borderWidthMm,
  })
}

function tableWidth(layout: Pp6SectionLayout) {
  const contentW = PAGE_W - layout.padSideMm * 2
  return contentW * (layout.tableWidthPct / 100)
}

function tableLeft(layout: Pp6SectionLayout) {
  return (PAGE_W - tableWidth(layout)) / 2
}

function drawScoreTableHeader(doc: jsPDF, layout: Pp6SectionLayout, y: number, textNudgeMm: number, showHours: boolean, annualCompact: boolean) {
  const x0 = tableLeft(layout)
  const cols = annualCompact ? [...SCORE_COLS_ANNUAL_MM] : [...SCORE_COLS_MM]
  const totalW = cols.reduce((a, b) => a + b, 0)
  const scale = tableWidth(layout) / totalW
  const widths = cols.map(c => c * scale)
  const row1 = layout.theadHeightMm
  const row2 = layout.theadHeightMm * 0.85
  const fontSize = ptFromCssPx(layout.fontTablePx)
  const borderWidthMm = layout.borderWidthMm ?? 0.3

  const drawHeaderCell = (cx: number, cy: number, cw: number, ch: number, text: string) => {
    drawCell(doc, cx, cy, cw, ch, text, { bold: true, fontSize, textNudgeMm, borderWidthMm })
  }

  let x = x0
  drawHeaderCell(x, y, widths[0], row1 + row2, 'ที่'); x += widths[0]
  drawHeaderCell(x, y, widths[1], row1 + row2, 'รหัสวิชา'); x += widths[1]
  drawHeaderCell(x, y, widths[2], row1 + row2, 'ชื่อวิชา'); x += widths[2]
  drawHeaderCell(x, y, widths[3], row1 + row2, 'ประเภท'); x += widths[3]
  drawHeaderCell(x, y, widths[4], row1 + row2, showHours ? 'จำนวน\nชม.' : 'น้ำหนัก'); x += widths[4]

  if (annualCompact) {
    drawHeaderCell(x, y, widths[5], row1 + row2, 'ภาคเรียนที่ 1\nคะแนน'); x += widths[5]
    drawHeaderCell(x, y, widths[6], row1 + row2, 'ภาคเรียนที่ 2\nคะแนน'); x += widths[6]
    drawHeaderCell(x, y, widths[7], row1 + row2, 'รวม'); x += widths[7]
    drawHeaderCell(x, y, widths[8], row1 + row2, 'เกรด')
    return { y: y + row1 + row2, widths, x0 }
  }

  const g1 = widths[5] + widths[6]
  const g2 = widths[7] + widths[8]
  const g3 = widths[9] + widths[10]
  drawHeaderCell(x, y, g1, row1, 'ภาคเรียนที่ 1')
  drawHeaderCell(x + g1, y, g2, row1, 'ภาคเรียนที่ 2')
  drawHeaderCell(x + g1 + g2, y, g3, row1, 'ปีการศึกษา')

  drawHeaderCell(x, y + row1, widths[5], row2, 'คะแนน')
  drawHeaderCell(x + widths[5], y + row1, widths[6], row2, 'เกรด')
  drawHeaderCell(x + g1, y + row1, widths[7], row2, 'คะแนน')
  drawHeaderCell(x + g1 + widths[7], y + row1, widths[8], row2, 'เกรด')
  drawHeaderCell(x + g1 + g2, y + row1, widths[9], row2, 'คะแนน')
  drawHeaderCell(x + g1 + g2 + widths[9], y + row1, widths[10], row2, 'เกรด')

  return { y: y + row1 + row2, widths, x0 }
}

async function drawStudentPage(
  doc: jsPDF,
  input: {
    data: ReportPayload
    student: ReportStudent
    term: 0 | 1 | 2
    ranked: boolean
    showGrade: boolean
    showHours: boolean
    showViceDirector: boolean
    layout: Pp6SectionLayout
    logoData: string | null
    homeroomSig: string | null
    academicSig: string | null
    directorSig: string | null
    rankMap: Map<string, number>
  },
) {
  const { data, student, term, ranked, showGrade, showHours, showViceDirector, layout, logoData, homeroomSig, academicSig, directorSig, rankMap } = input
  const subjects = sortSubjectsByMoeCurriculum(data.subjects || [], item => item.subject, data.classroom?.level)
  const padX = layout.padSideMm
  const contentTop = layout.padTopMm
  const cellNudge = layout.cellTextNudgeMm ?? -0.85
  const borderW = layout.borderWidthMm ?? 0.3
  let y = contentTop

  const cell = (
    x: number,
    cy: number,
    w: number,
    h: number,
    text: string,
    opts?: Parameters<typeof drawCell>[6],
  ) => drawCell(doc, x, cy, w, h, text, { textNudgeMm: cellNudge, borderWidthMm: borderW, ...opts })

  // doc mark
  doc.setFont('THSarabunNew', 'bold')
  doc.setFontSize(ptFromCssPx(layout.docMarkFontPx))
  setText(doc)
  doc.text('ปพ.6', PAGE_W - layout.docMarkRightMm, layout.docMarkTopMm, { align: 'right', baseline: 'top' })

  // header
  const headTop = y + layout.headTopMm
  const logoSize = layout.logoSizeMm
  const logoTop = headTop + (layout.logoTopOffsetMm ?? 2)
  if (logoData) {
    doc.addImage(logoData, 'JPEG', layout.logoLeftMm, logoTop, logoSize, logoSize)
  } else {
    setStroke(doc, [203, 213, 225], 0.4)
    doc.rect(layout.logoLeftMm, logoTop, logoSize, logoSize)
    doc.setFontSize(8)
    doc.text((data.school?.name || 'รร').slice(0, 2), layout.logoLeftMm + logoSize / 2, logoTop + logoSize / 2, {
      align: 'center',
      baseline: 'middle',
    })
  }

  const title = term === 1
    ? 'แบบรายงานความก้าวหน้าการเรียน ภาคเรียนที่ 1'
    : 'แบบรายงานผลการพัฒนาคุณภาพผู้เรียนรายบุคคล'
  doc.setFont('THSarabunNew', 'bold')
  doc.setFontSize(ptFromCssPx(layout.fontH1Px))
  doc.text(`${title} ปีการศึกษา ${data.academicYear?.year_be || '-'}`, PAGE_W / 2, headTop + (layout.titleOffsetYMm ?? 8), {
    align: 'center',
    baseline: 'middle',
  })
  doc.setFontSize(ptFromCssPx(layout.fontSubPx))
  const schoolDisplayName = (data.school?.name || '-').trim().replace(/^โรงเรียน\s*/, '')
  doc.text(
    `โรงเรียน${schoolDisplayName || '-'} อำเภอ ${data.school?.district || '-'} ${schoolOfficeLine(data)}`,
    PAGE_W / 2,
    headTop + (layout.schoolLineOffsetYMm ?? 14),
    { align: 'center', baseline: 'middle' },
  )

  y = Math.max(logoTop + logoSize, headTop + (layout.schoolLineOffsetYMm ?? 14) + 4)
    + (layout.afterHeaderGapMm ?? layout.sectionGapMm)

  // student line — แยกป้ายกับค่า แบบพรีวิว
  const studentFont = ptFromCssPx(layout.fontStudentLinePx)
  doc.setFont('THSarabunNew', 'normal')
  doc.setFontSize(studentFont)
  setText(doc)
  const studentBits: Array<{ label: string; value: string; underline?: boolean }> = [
    { label: 'เลขประจำตัวนักเรียน', value: student.student_code || '-', underline: true },
    { label: 'ชื่อ-นามสกุล', value: studentName(student), underline: true },
    { label: 'ชั้น', value: classLabel(data.classroom), underline: true },
    { label: '', value: termTitle(term), underline: true },
  ]
  const bitGap = 1.5
  const bitWidths = studentBits.map(bit => {
    doc.setFont('THSarabunNew', 'bold')
    const labelW = bit.label ? doc.getTextWidth(bit.label) + 1 : 0
    doc.setFont('THSarabunNew', 'bold')
    const valueW = doc.getTextWidth(bit.value) + (bit.underline ? 2.5 : 1)
    return labelW + valueW
  })
  const totalBitsW = bitWidths.reduce((a, b) => a + b, 0) + bitGap * (studentBits.length - 1)
  let bx = (PAGE_W - totalBitsW) / 2
  const lineY = y + 3.2
  studentBits.forEach((bit, i) => {
    if (bit.label) {
      doc.setFont('THSarabunNew', 'bold')
      doc.text(bit.label, bx, lineY, { baseline: 'middle' })
      bx += doc.getTextWidth(bit.label) + 1
    }
    doc.setFont('THSarabunNew', 'bold')
    const vw = doc.getTextWidth(bit.value) + (bit.underline ? 2.5 : 1)
    doc.text(bit.value, bx + vw / 2, lineY, { align: 'center', baseline: 'middle' })
    if (bit.underline) {
      setStroke(doc, BORDER, 0.35)
      doc.line(bx, lineY + 2.8, bx + vw, lineY + 2.8)
    }
    bx += vw + bitGap
    void i
  })
  y += (layout.studentLineHeightMm ?? 8) + (layout.afterStudentGapMm ?? layout.sectionGapMm)

  // score table
  const annualCompact = term !== 1
  const header = drawScoreTableHeader(doc, layout, y, cellNudge, showHours, annualCompact)
  y = header.y
  const rowH = Math.max(px(layout.rowHeightPx), 5.2)
  const tableFont = ptFromCssPx(layout.fontTablePx)
  const nameFont = ptFromCssPx(layout.fontNamePx)
  const paddedSubjects: Array<ReportSubject | null> = [...subjects]
  while (paddedSubjects.length < layout.minSubjectRows) paddedSubjects.push(null)

  paddedSubjects.forEach((subject, index) => {
    const mutedTerm2 = term === 1
    let x = header.x0
    const cells: Array<{ text: string; align?: 'left' | 'center'; muted?: boolean; fontSize?: number }> = []
    if (annualCompact) {
      if (!subject) {
        cells.push(
          { text: String(index + 1) },
          { text: '' },
          { text: '', align: 'left' },
          { text: '' },
          { text: '' },
          { text: '' },
          { text: '' },
          { text: '' },
          { text: '' },
        )
      } else {
        const term1 = pp6TermScore(data, student.id, subject.class_subject_id, 1)
        const term2 = pp6TermScore(data, student.id, subject.class_subject_id, 2)
        const annual = pp6AnnualScore(data, student.id, subject.class_subject_id)
        cells.push(
          { text: String(index + 1) },
          { text: subject.subject.code || '' },
          { text: subject.subject.name || '', align: 'left', fontSize: nameFont },
          { text: pp6SubjectType(subject) },
          { text: formatPp6Number(pp6SubjectDisplayUnit(subject, showHours)) },
          { text: formatPp6Number(term1.total) },
          { text: formatPp6Number(term2.total) },
          { text: formatPp6Number(annual.total) },
          { text: formatPp6Number(annual.grade, 1) },
        )
      }
    } else if (!subject) {
      cells.push(
        { text: String(index + 1) },
        { text: '' },
        { text: '', align: 'left' },
        { text: '' },
        { text: '' },
        { text: '' },
        { text: '', muted: term === 1 && !showGrade },
        { text: '', muted: mutedTerm2 },
        { text: '', muted: mutedTerm2 },
        { text: '', muted: mutedTerm2 },
        { text: '', muted: mutedTerm2 },
      )
    } else {
      const term1 = pp6TermScore(data, student.id, subject.class_subject_id, 1)
      const term2 = pp6TermScore(data, student.id, subject.class_subject_id, 2)
      const annual = pp6AnnualScore(data, student.id, subject.class_subject_id)
      cells.push(
        { text: String(index + 1) },
        { text: subject.subject.code || '' },
        { text: subject.subject.name || '', align: 'left', fontSize: nameFont },
        { text: pp6SubjectType(subject) },
        { text: formatPp6Number(pp6SubjectDisplayUnit(subject, showHours)) },
        { text: formatPp6Number(term1.total) },
        { text: term !== 1 || showGrade ? formatPp6Number(term1.grade, 1) : '', muted: term === 1 && !showGrade },
        { text: term === 1 ? '' : formatPp6Number(term2.total), muted: mutedTerm2 },
        { text: term === 1 ? '' : formatPp6Number(term2.grade, 1), muted: mutedTerm2 },
        { text: term === 1 ? '' : formatPp6Number(annual.total), muted: mutedTerm2 },
        { text: term === 1 ? '' : formatPp6Number(annual.grade, 1), muted: mutedTerm2 },
      )
    }
    cells.forEach((c, i) => {
      cell(x, y, header.widths[i], rowH, c.text, {
        align: c.align || 'center',
        fontSize: c.fontSize || tableFont,
        muted: c.muted,
      })
      x += header.widths[i]
    })
    y += rowH
  })

  y += layout.afterScoreGapMm ?? layout.sectionGapMm

  if (ranked && term === 1) {
    doc.setFont('THSarabunNew', 'bold')
    doc.setFontSize(ptFromCssPx(layout.fontBasePx))
    setText(doc)
    y += layout.rankGapTopMm ?? 2
    doc.text(`ได้อันดับที่ ${rankMap.get(student.id) || '-'} ของห้อง`, tableLeft(layout) + tableWidth(layout), y + 2.2, {
      align: 'right',
      baseline: 'middle',
    })
    y += 5 + (layout.rankGapBottomMm ?? 3)
  }

  if (term === 1) {
    doc.setFont('THSarabunNew', 'bold')
    const noteFontPt = ptFromCssPx(layout.fontNotePx)
    doc.setFontSize(noteFontPt)
    doc.setTextColor(255, 0, 0)
    const note = 'หมายเหตุ.- ภาคเรียนที่ 1 จะเป็นการรายงานความก้าวหน้าทางการเรียนของผู้เรียน ส่วนผลการพัฒนาคุณภาพผู้เรียน นั้น โรงเรียนจะรายงานให้ผู้ปกครองทราบเมื่อสิ้นปีการศึกษา เกรดที่แสดงนี้ เป็นเพียงการเทียบเคียงเกณฑ์การวัดผล ไม่ใช่เกรดจริง'
    const noteLines: string[] = doc.splitTextToSize(note, tableWidth(layout))
    y += layout.noteGapTopMm ?? 2
    const lineFactor = layout.noteLineHeight ?? 0.85
    const lineH = noteFontPt * 0.352777778 * lineFactor
    noteLines.forEach((line, i) => {
      doc.text(line, tableLeft(layout), y + i * lineH, { baseline: 'top' })
    })
    setText(doc)
    y += noteLines.length * lineH + (layout.noteGapBottomMm ?? 2)
  }

  y += layout.activityGapTopMm ?? 0

  // activity table — แสดงเฉพาะกิจกรรมที่เปิดใช้งานของช่วงชั้นนี้
  const actW = tableWidth(layout)
  const actX = tableLeft(layout)
  const activeActivities = pp6ActiveActivities(data)
  const baseActH = layout.activityRowHeightMm ?? 6.4
  const actH = activeActivities.length > 4 ? Math.max(4.8, (baseActH * 4) / activeActivities.length) : baseActH
  const actFont = ptFromCssPx(activeActivities.length > 5 ? 13.5 : 15)
  const codeW = 19
  const hoursW = actW * 0.15
  const resultW = actW * 0.15
  const nameW = actW - codeW - hoursW - resultW
  cell(actX, y, codeW + nameW, actH, 'กิจกรรมพัฒนาผู้เรียน', { bold: true, fontSize: actFont })
  cell(actX + codeW + nameW, y, hoursW, actH, 'จำนวนชั่วโมง', { bold: true, fontSize: actFont })
  cell(actX + codeW + nameW + hoursW, y, resultW, actH, 'ผลการประเมิน', { bold: true, fontSize: actFont })
  y += actH

  const activityRow = rowFor(data.evaluations.activities || [], student.id)
  activeActivities.forEach((act, index) => {
    cell(actX, y, codeW, actH, pp6ActivityCode(data, index), { bold: true, fontSize: actFont })
    cell(actX + codeW, y, nameW, actH, act.label, { align: 'left', fontSize: actFont, noFit: true })
    cell(actX + codeW + nameW, y, hoursW, actH, String(act.hours_per_year ?? 0), { fontSize: actFont })
    cell(actX + codeW + nameW + hoursW, y, resultW, actH,
      term === 1 ? '' : pp6ActivityResult(activityRow as Record<string, unknown> | null, act.field_key),
      { fontSize: actFont, muted: term === 1 },
    )
    y += actH
  })

  y += layout.afterActivityGapMm ?? layout.sectionGapMm
  y += layout.summaryGapTopMm ?? 0

  if (term !== 1) {
    const gpa = studentGpa(data, student.id, subjects)
    doc.setFont('THSarabunNew', 'bold')
    doc.setFontSize(ptFromCssPx(layout.fontBasePx))
    setText(doc)
    const gpaText = `ผลการเรียนเฉลี่ย (GPA) ${gpa === null ? '-' : gpa.toFixed(2)}`
    if (ranked) {
      doc.text(gpaText, tableLeft(layout), y + 3, { align: 'left', baseline: 'middle' })
      doc.text(`ได้อันดับที่ ${rankMap.get(student.id) || '-'} ของห้อง`, tableLeft(layout) + tableWidth(layout), y + 3, {
        align: 'right',
        baseline: 'middle',
      })
    } else {
      doc.text(gpaText, PAGE_W / 2, y + 3, { align: 'center', baseline: 'middle' })
    }
    y += 7
  }

  // bottom grid
  const characterRow = rowForTerm(data.evaluations.character || [], student.id, term)
  const readingRow = rowForTerm(data.evaluations.reading || [], student.id, term)
  const basicUnits = subjects.filter(s => pp6SubjectType(s) === 'พื้นฐาน').reduce((sum, s) => sum + pp6SubjectDisplayUnit(s, showHours), 0)
  const electiveUnits = subjects.filter(s => pp6SubjectType(s) === 'เพิ่มเติม').reduce((sum, s) => sum + pp6SubjectDisplayUnit(s, showHours), 0)

  const bottomTop = y
  // ตรง CSS: grid 89mm + signatures
  const summaryW = layout.summaryWidthMm ?? 89
  const summaryX = actX
  const sumH = layout.summaryRowHeightMm ?? 6.2
  const sumFont = ptFromCssPx(15)
  const unitHeading = showHours ? 'จำนวนชั่วโมง' : 'จำนวนหน่วยกิต/น้ำหนัก'
  const summaryRows: Array<{ label: string; value: string; header?: boolean }> = [
    { label: 'สรุปผลการประเมิน', value: '', header: true },
    { label: `${unitHeading}วิชาพื้นฐานที่ได้`, value: term === 1 ? '' : formatPp6Number(basicUnits) },
    { label: `${unitHeading}วิชาเพิ่มเติมที่ได้`, value: term === 1 ? '' : formatPp6Number(electiveUnits) },
    { label: `รวม${unitHeading}ที่ได้`, value: term === 1 ? '' : formatPp6Number(basicUnits + electiveUnits) },
    { label: 'การประเมินคุณลักษณะ', value: '', header: true },
    { label: 'ผลการประเมินคุณลักษณะอันพึงประสงค์', value: term === 1 ? '' : levelFromAverage(averageScore(characterRow, CHARACTER_KEYS)) },
    { label: 'ผลการประเมินการอ่าน คิด วิเคราะห์และเขียน', value: term === 1 ? '' : levelFromAverage(averageScore(readingRow, READING_KEYS)) },
    { label: 'ผลการประเมินกิจกรรมพัฒนาผู้เรียน', value: term === 1 ? '' : pp6ActivityOverall(activityRow as Record<string, unknown> | null, activeActivities) },
  ]

  let sy = bottomTop
  summaryRows.forEach(row => {
    drawLabelValueRow(doc, summaryX, sy, summaryW, sumH, row.label, row.value, {
      fontSize: sumFont,
      muted: term === 1 && !row.header,
      header: row.header,
      textNudgeMm: cellNudge,
      borderWidthMm: borderW,
      valueColWidthMm: layout.valueColWidthMm ?? 20,
    })
    sy += sumH
  })

  // signatures — เผื่อพื้นที่ว่างสำหรับลงลายมือชื่อจริงอย่างสะดวก
  const sigX = summaryX + summaryW + 4
  const sigW = PAGE_W - padX - sigX
  const sigTiers = showViceDirector ? 3 : 2
  const maxSigBottom = 297 - Math.max(6, layout.padBottomMm)
  const targetSigAreaH = showViceDirector
    ? Math.min(68, Math.max(sy - bottomTop, maxSigBottom - bottomTop))
    : Math.max(sy - bottomTop, 46)
  const sigBlockH = targetSigAreaH / sigTiers
  const drawSign = async (
    blockY: number,
    sigUrl: string | null,
    name: string,
    lines: string[],
    boxX = sigX,
    boxW = sigW,
  ) => {
    const imgH = showViceDirector ? Math.min(11.5, Math.max(9.5, sigBlockH - 10.5)) : 11
    const imgW = Math.min(26, Math.max(16, boxW - 8))
    if (sigUrl) {
      try {
        doc.addImage(sigUrl, 'JPEG', boxX + (boxW - imgW) / 2, blockY, imgW, imgH)
      } catch {
        setStroke(doc, BORDER, 0.3)
        doc.line(boxX + 2, blockY + imgH, boxX + boxW - 2, blockY + imgH)
      }
    } else {
      setStroke(doc, BORDER, 0.3)
      doc.line(boxX + 2, blockY + imgH, boxX + boxW - 2, blockY + imgH)
    }
    doc.setFont('THSarabunNew', 'normal')
    const sigFont = ptFromCssPx(showViceDirector ? 14.5 : 16)
    doc.setFontSize(sigFont)
    const nameText = fitText(doc, `(${name})`, boxW - 2)
    const nameOffset = showViceDirector ? 3.6 : 4.2
    const lineStep = showViceDirector ? 3.5 : 4
    doc.text(nameText, boxX + boxW / 2, blockY + imgH + nameOffset, { align: 'center' })
    lines.forEach((line, i) => {
      doc.text(fitText(doc, line, boxW + 2), boxX + boxW / 2, blockY + imgH + nameOffset + lineStep + i * lineStep, { align: 'center' })
    })
  }

  const teachers = homeroomTeacherNames(data.classroom)
  const directorPos = directorActingPositionLine(data.school)
  if (teachers.length >= 2) {
    const gap = 3
    const colW = (sigW - gap) / 2
    await drawSign(bottomTop, homeroomSig, teachers[0], ['ครูประจำชั้น'], sigX, colW)
    await drawSign(bottomTop, null, teachers[1], ['ครูประจำชั้น'], sigX + colW + gap, colW)
  } else {
    await drawSign(bottomTop, homeroomSig, teachers[0] || '-', ['ครูประจำชั้น'])
  }
  if (showViceDirector) {
    await drawSign(
      bottomTop + sigBlockH,
      academicSig,
      viceDirectorDisplayName(data.school),
      [viceDirectorPositionLine(data.school)],
    )
    await drawSign(
      bottomTop + sigBlockH * 2,
      directorSig,
      directorDisplayName(data.school),
      [directorPos, directorSchoolLine(data.school)].filter(Boolean) as string[],
    )
  } else {
    await drawSign(
      bottomTop + sigBlockH,
      directorSig,
      directorDisplayName(data.school),
      [directorPos, directorSchoolLine(data.school)].filter(Boolean) as string[],
    )
  }
}

/**
 * สร้าง PDF ปพ.6 ด้วย jsPDF (แนวเดียวกับธุรการชั้นเรียน — ไม่ผ่าน Puppeteer)
 */
export async function buildPp6PdfBlob(options: Pp6PdfOptions, buildOptions?: Pp6PdfBuildOptions) {
  const loadImage = buildOptions?.loadImage ?? loadImageDataUrl
  const data = options.data
  if (!data?.students?.length) throw new Error('ไม่พบข้อมูลนักเรียนสำหรับสร้าง ปพ.6')

  const layout = { ...DEFAULT_PP6_SECTION_LAYOUT, ...options.layout }
  const term = options.term
  const ranked = options.ranked !== false
  const showGrade = options.showGrade !== false
  const showHours = options.showHours !== false
  const showViceDirector = options.showViceDirector === true
  const students = options.individual && options.selectedStudentId
    ? data.students.filter(s => s.id === options.selectedStudentId)
    : data.students
  if (!students.length) throw new Error('ไม่พบนักเรียนที่เลือก')

  const doc = buildOptions?.doc ?? new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  })
  if (!buildOptions?.skipApplyFonts) await applyThaiFonts(doc)

  if (isSecondaryClassLevel(data.classroom?.level)) {
    const logoData = await loadImage(data.school?.logo_url, 160, 0.7)
    const terms: Array<1 | 2> = term === 0 ? [1, 2] : [term]
    const termImages = Object.fromEntries(await Promise.all(terms.map(async activeTerm => {
      // A report containing both semesters must never reuse the other semester's signature.
      const signatures = data.termDocumentSignatures?.[activeTerm]
      const [homeroom, director] = await Promise.all([loadImage(signatures?.homeroom, 220, 0.75), loadImage(signatures?.director, 220, 0.75)])
      return [activeTerm, { homeroom, director }]
    })))
    drawSecondaryPp6(doc, data, students, term, showGrade, ranked, { logo: logoData, homeroom: null, director: null, terms: termImages })
    return { blob: doc.output('blob'), fileName: (options.fileName || `ปพ.6 มัธยม_${data.classroom?.level}-${data.classroom?.room}_${data.academicYear?.year_be}_ภาค${term || '1-2'}.pdf`).replace(/[\\/:*?"<>|]/g, '-') }
  }
  const [logoData, homeroomSig, academicSig, directorSig] = await Promise.all([
    loadImage(data.school?.logo_url, 160, 0.7),
    loadImage(data.documentSignatures?.homeroom, 220, 0.75),
    loadImage(data.documentSignatures?.academic_head, 220, 0.75),
    loadImage(data.documentSignatures?.director, 220, 0.75),
  ])

  const rankMap = buildPp6RankMap(data, data.subjects || [], term)

  for (let i = 0; i < students.length; i++) {
    if (i > 0) doc.addPage()
    await drawStudentPage(doc, {
      data,
      student: students[i],
      term,
      ranked,
      showGrade,
      showHours,
      showViceDirector,
      layout,
      logoData,
      homeroomSig,
      academicSig,
      directorSig,
      rankMap,
    })
  }

  const classText = data.classroom ? `${data.classroom.level}-${data.classroom.room}` : 'ปพ6'
  const yearText = data.academicYear?.year_be || ''
  const fileName = (options.fileName
    || `ปพ.6 นักเรียน_${classText}_${yearText}.pdf`).replace(/[\\/:*?"<>|]/g, '-')

  return {
    blob: doc.output('blob'),
    fileName,
  }
}
