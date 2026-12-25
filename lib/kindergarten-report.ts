// XSS-safe A4 Early Childhood Development Report Builder (สมุดรายงานประจำตัวเด็กอนุบาล)
// Strictly screen-theme independent (clean official white A4 paper for print / Save as PDF).

import { escapeHtml } from './projects'
import {
  formatKindergartenClassroomLabel,
  KINDERGARTEN_DOMAINS,
  KINDERGARTEN_STANDARDS,
  kindergartenLevelText,
  summarizeKindergartenStudent,
  type KindergartenEvaluationRecord,
} from './kindergarten'
import {
  directorActingPositionLine,
  directorDisplayName,
  directorSchoolLine,
  viceDirectorDisplayName,
  viceDirectorPositionLine,
  type SchoolDirectorInfo,
} from './school-director'
import { expandEducationAreaOffice } from './education-area-office'

export type KindergartenReportSchool = SchoolDirectorInfo & {
  logo_url?: string | null
  district?: string | null
  province?: string | null
  area_office?: string | null
  department?: string | null
}

export type KindergartenReportStudent = {
  id: string
  student_number: number
  student_code: string | null
  prefix: string | null
  first_name: string
  last_name: string
}

export type KindergartenPrintLayout = {
  marginMm: number
  fontSizePt: number
  lineHeight: number
  showViceDirector: boolean
  showParentSignature: boolean
}

export const DEFAULT_KINDERGARTEN_PRINT_LAYOUT: KindergartenPrintLayout = {
  marginMm: 14,
  fontSizePt: 14.5,
  lineHeight: 1.38,
  showViceDirector: true,
  showParentSignature: true,
}

function clampLayout(layout?: Partial<KindergartenPrintLayout>): KindergartenPrintLayout {
  const m = Number(layout?.marginMm ?? DEFAULT_KINDERGARTEN_PRINT_LAYOUT.marginMm)
  const f = Number(layout?.fontSizePt ?? DEFAULT_KINDERGARTEN_PRINT_LAYOUT.fontSizePt)
  const lh = Number(layout?.lineHeight ?? DEFAULT_KINDERGARTEN_PRINT_LAYOUT.lineHeight)
  return {
    marginMm: Number.isFinite(m) ? Math.min(24, Math.max(8, m)) : DEFAULT_KINDERGARTEN_PRINT_LAYOUT.marginMm,
    fontSizePt: Number.isFinite(f) ? Math.min(17, Math.max(11, f)) : DEFAULT_KINDERGARTEN_PRINT_LAYOUT.fontSizePt,
    lineHeight: Number.isFinite(lh) ? Math.min(1.7, Math.max(1.15, lh)) : DEFAULT_KINDERGARTEN_PRINT_LAYOUT.lineHeight,
    showViceDirector: layout?.showViceDirector ?? DEFAULT_KINDERGARTEN_PRINT_LAYOUT.showViceDirector,
    showParentSignature: layout?.showParentSignature ?? DEFAULT_KINDERGARTEN_PRINT_LAYOUT.showParentSignature,
  }
}

function schoolDisplayName(name: string | null | undefined): string {
  const clean = (name || '').trim().replace(/^โรงเรียน\s*/, '')
  return clean ? `โรงเรียน${clean}` : 'โรงเรียน'
}

function schoolOfficeLine(school: KindergartenReportSchool): string {
  const raw = school.area_office || school.department || [school.district, school.province].filter(Boolean).join(' ')
  return raw ? expandEducationAreaOffice(raw) : ''
}

function formatMetric(value: number | null | undefined, suffix: string): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '-'
  return `${Number(value)} ${suffix}`.trim()
}

export function buildKindergartenReportHtml(params: {
  school: KindergartenReportSchool
  yearBe: number
  classroom: { level: string; room: number; homeroomTeachers: string[] }
  termMode: 0 | 1 | 2
  students: KindergartenReportStudent[]
  term1Records: Map<string, KindergartenEvaluationRecord>
  term2Records: Map<string, KindergartenEvaluationRecord>
  layout?: Partial<KindergartenPrintLayout>
}): string {
  const layout = clampLayout(params.layout)
  const { school, yearBe, classroom, termMode, students, term1Records, term2Records } = params
  const showT1 = termMode === 0 || termMode === 1
  const showT2 = termMode === 0 || termMode === 2
  const termSubtitle = termMode === 1
    ? `ภาคเรียนที่ 1 ปีการศึกษา ${yearBe}`
    : termMode === 2
      ? `ภาคเรียนที่ 2 ปีการศึกษา ${yearBe}`
      : `ประจำปีการศึกษา ${yearBe} (ภาคเรียนที่ 1 – 2)`

  const office = schoolOfficeLine(school)
  const directorPos = directorActingPositionLine(school)
  const teacherLine = classroom.homeroomTeachers.filter(Boolean).join(' / ') || '....................................................'

  const pagesHtml = students.map(student => {
    const fullName = `${student.prefix || ''}${student.first_name} ${student.last_name}`.trim()
    const rec1 = term1Records.get(student.id) || null
    const rec2 = term2Records.get(student.id) || null
    const sum1 = rec1 ? summarizeKindergartenStudent(rec1.scores) : null
    const sum2 = rec2 ? summarizeKindergartenStudent(rec2.scores) : null
    const latestRec = (showT2 && rec2) || rec1

    const domainRowsHtml = KINDERGARTEN_DOMAINS.map(domain => {
      const standards = KINDERGARTEN_STANDARDS.filter(s => s.domain === domain.id)
      const d1 = sum1?.byDomain.find(d => d.domain.id === domain.id)
      const d2 = sum2?.byDomain.find(d => d.domain.id === domain.id)
      const colSpan = 2 + (showT1 ? 1 : 0) + (showT2 ? 1 : 0)

      const headerRow = `
        <tr class="domain-row">
          <td colspan="${colSpan}">
            <strong>${escapeHtml(domain.label)}</strong>
            <span class="domain-summary">
              ${showT1 ? `ภาค 1: ${escapeHtml(d1?.label || '-')}` : ''}
              ${showT1 && showT2 ? ' · ' : ''}
              ${showT2 ? `ภาค 2: ${escapeHtml(d2?.label || '-')}` : ''}
            </span>
          </td>
        </tr>
      `

      const standardRows = standards.map(std => {
        const v1 = rec1?.scores?.[std.key] ?? null
        const v2 = rec2?.scores?.[std.key] ?? null
        return `
          <tr>
            <td class="center">${std.number}</td>
            <td>${escapeHtml(std.title)}</td>
            ${showT1 ? `<td class="center">${escapeHtml(kindergartenLevelText(v1))}</td>` : ''}
            ${showT2 ? `<td class="center">${escapeHtml(kindergartenLevelText(v2))}</td>` : ''}
          </tr>
        `
      }).join('')

      return headerRow + standardRows
    }).join('')

    const noteBlocks = [
      showT1 && rec1?.teacher_note?.trim() ? `ภาคเรียนที่ 1: ${rec1.teacher_note.trim()}` : '',
      showT2 && rec2?.teacher_note?.trim() ? `ภาคเรียนที่ 2: ${rec2.teacher_note.trim()}` : '',
    ].filter(Boolean)

    const logoHtml = school.logo_url
      ? `<img src="${escapeHtml(school.logo_url)}" alt="โลโก้โรงเรียน" />`
      : `<span>${escapeHtml(schoolDisplayName(school.name).replace(/^โรงเรียน/, '').slice(0, 2) || 'รร')}</span>`

    const attendanceText = latestRec?.days_present != null && latestRec?.days_total != null
      ? `${latestRec.days_present} / ${latestRec.days_total} วัน`
      : latestRec?.days_present != null
        ? `${latestRec.days_present} วัน`
        : '-'

    return `
      <section class="sheet">
        <header class="doc-head">
          <div class="doc-logo">${logoHtml}</div>
          <div class="doc-title-wrap">
            <h1>แบบรายงานพัฒนาการเด็กปฐมวัยรายบุคคล</h1>
            <p class="sub">${escapeHtml(termSubtitle)}</p>
            <p class="school">${escapeHtml(schoolDisplayName(school.name))}${office ? ` · ${escapeHtml(office)}` : ''}</p>
          </div>
          <div class="doc-badge">ปฐมวัย</div>
        </header>

        <div class="student-strip">
          <div><strong>ชื่อ-นามสกุล:</strong> ${escapeHtml(fullName)}</div>
          <div><strong>เลขที่:</strong> ${student.student_number} &nbsp; <strong>รหัส:</strong> ${escapeHtml(student.student_code || '-')}</div>
          <div><strong>ระดับชั้น:</strong> ${escapeHtml(formatKindergartenClassroomLabel(classroom.level, classroom.room))}</div>
          <div><strong>น้ำหนัก/ส่วนสูง:</strong> ${escapeHtml(formatMetric(latestRec?.weight_kg, 'กก.'))} / ${escapeHtml(formatMetric(latestRec?.height_cm, 'ซม.'))} &nbsp; <strong>มาเรียน:</strong> ${escapeHtml(attendanceText)}</div>
        </div>

        <table class="dev-table">
          <thead>
            <tr>
              <th style="width:42px;">มฐ.</th>
              <th>มาตรฐานคุณลักษณะที่พึงประสงค์ (หลักสูตรการศึกษาปฐมวัย พ.ศ. 2560)</th>
              ${showT1 ? '<th style="width:94px;">ภาคเรียนที่ 1</th>' : ''}
              ${showT2 ? '<th style="width:94px;">ภาคเรียนที่ 2</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${domainRowsHtml}
          </tbody>
        </table>

        <div class="summary-bar">
          <div>
            <strong>สรุปพัฒนาการรวม 4 ด้าน:</strong>
            ${showT1 ? `ภาคเรียนที่ 1: <b>${escapeHtml(sum1?.overallLabel || '-')}</b>` : ''}
            ${showT1 && showT2 ? ' &nbsp;|&nbsp; ' : ''}
            ${showT2 ? `ภาคเรียนที่ 2: <b>${escapeHtml(sum2?.overallLabel || '-')}</b>` : ''}
          </div>
          <div class="legend">เกณฑ์ระดับคุณภาพ: 3 = ดี · 2 = พอใช้ · 1 = ควรเสริม</div>
        </div>

        <div class="note-box">
          <strong>บันทึกพฤติกรรมเด่นและข้อเสนอแนะครูประจำชั้น:</strong>
          <div class="note-text">${noteBlocks.length ? escapeHtml(noteBlocks.join('\n')) : '........................................................................................................................................................................'}</div>
        </div>

        <div class="sig-grid ${layout.showViceDirector ? 'sig-3' : 'sig-2'}">
          <div class="sig-item">
            <div class="sig-line">ลงชื่อ ...............................................</div>
            <div>(${escapeHtml(teacherLine)})</div>
            <div class="sig-role">ครูประจำชั้น</div>
          </div>
          ${layout.showViceDirector ? `
            <div class="sig-item">
              <div class="sig-line">ลงชื่อ ...............................................</div>
              <div>(${escapeHtml(viceDirectorDisplayName(school))})</div>
              <div class="sig-role">${escapeHtml(viceDirectorPositionLine(school))}</div>
            </div>
          ` : ''}
          <div class="sig-item">
            <div class="sig-line">ลงชื่อ ...............................................</div>
            <div>(${escapeHtml(directorDisplayName(school))})</div>
            ${directorPos ? `<div class="sig-role">${escapeHtml(directorPos)}</div>` : ''}
            <div class="sig-role">${escapeHtml(directorSchoolLine(school))}</div>
          </div>
        </div>

        ${layout.showParentSignature ? `
          <div class="parent-box">
            <div><strong>ความเห็นผู้ปกครอง:</strong> .............................................................................................................................................</div>
            <div class="parent-sig">ลงชื่อ ................................................... ผู้ปกครอง &nbsp;&nbsp;&nbsp; วันที่ ........ / ................ / ............</div>
          </div>
        ` : ''}
      </section>
    `
  }).join('')

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>แบบรายงานพัฒนาการเด็กปฐมวัย - ${escapeHtml(classroom.level)}/${classroom.room}</title>
  <style>
    @page { size: A4 portrait; margin: ${layout.marginMm}mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #e9eef5;
      color: #111827;
      font-family: 'Sarabun', 'TH Sarabun New', 'Noto Sans Thai', sans-serif;
      font-size: ${layout.fontSizePt}pt;
      line-height: ${layout.lineHeight};
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      width: 210mm;
      min-height: 297mm;
      margin: 12px auto;
      padding: ${layout.marginMm}mm;
      background: #ffffff;
      box-shadow: 0 4px 18px rgba(15, 23, 42, 0.14);
      page-break-after: always;
    }
    .sheet:last-child { page-break-after: auto; }
    @media print {
      html, body { background: #ffffff; }
      .sheet { width: auto; min-height: auto; margin: 0; padding: 0; box-shadow: none; }
    }
    .doc-head {
      display: grid;
      grid-template-columns: 54px 1fr 54px;
      align-items: center;
      gap: 8px;
      margin-bottom: 8px;
    }
    .doc-logo {
      width: 50px;
      height: 50px;
      border: 1px solid #cbd5e1;
      border-radius: 50%;
      display: grid;
      place-items: center;
      overflow: hidden;
      font-weight: 700;
      font-size: 12pt;
    }
    .doc-logo img { width: 46px; height: 46px; object-fit: contain; }
    .doc-title-wrap { text-align: center; }
    .doc-title-wrap h1 { margin: 0; font-size: 1.25em; font-weight: 700; }
    .doc-title-wrap .sub { margin: 1px 0 0; font-weight: 700; font-size: 0.96em; }
    .doc-title-wrap .school { margin: 1px 0 0; font-size: 0.9em; color: #374151; }
    .doc-badge {
      border: 1.5px solid #111827;
      border-radius: 6px;
      text-align: center;
      font-weight: 700;
      font-size: 0.88em;
      padding: 3px 4px;
    }
    .student-strip {
      display: grid;
      grid-template-columns: 1.2fr 1fr;
      gap: 3px 12px;
      border: 1px solid #111827;
      border-radius: 4px;
      padding: 6px 10px;
      margin-bottom: 8px;
      font-size: 0.92em;
    }
    table.dev-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.88em;
      margin-bottom: 8px;
    }
    table.dev-table th, table.dev-table td {
      border: 1px solid #111827;
      padding: 3px 6px;
      vertical-align: middle;
    }
    table.dev-table th {
      background: #f3f4f6;
      font-weight: 700;
      text-align: center;
    }
    tr.domain-row td {
      background: #eef2f7;
      padding: 4px 8px;
    }
    .domain-summary {
      float: right;
      font-size: 0.92em;
      font-weight: 700;
    }
    .center { text-align: center; white-space: nowrap; }
    .summary-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      border: 1px solid #111827;
      background: #f9fafb;
      padding: 5px 10px;
      margin-bottom: 8px;
      font-size: 0.9em;
    }
    .legend { font-size: 0.86em; color: #374151; }
    .note-box {
      border: 1px solid #111827;
      padding: 6px 10px;
      min-height: 46px;
      margin-bottom: 12px;
      font-size: 0.9em;
    }
    .note-text {
      margin-top: 3px;
      white-space: pre-wrap;
    }
    .sig-grid {
      display: grid;
      gap: 10px;
      margin-top: 10px;
      font-size: 0.88em;
    }
    .sig-2 { grid-template-columns: repeat(2, 1fr); }
    .sig-3 { grid-template-columns: repeat(3, 1fr); }
    .sig-item { text-align: center; }
    .sig-line { margin-top: 18px; margin-bottom: 2px; }
    .sig-role { font-size: 0.92em; color: #374151; }
    .parent-box {
      margin-top: 10px;
      border-top: 1px dashed #6b7280;
      padding-top: 8px;
      font-size: 0.88em;
    }
    .parent-sig {
      margin-top: 14px;
      text-align: right;
    }
  </style>
</head>
<body>${pagesHtml}</body>
</html>`
}
