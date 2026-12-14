import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { applyThaiFonts, loadImageDataUrl } from './jspdf-thai-font'
import { scheduleSchoolName } from './schedule-school-name'

type StaffTable = {
  schoolName: string
  schoolLogoUrl?: string | null
  title: string
  headers: string[]
  widths: number[]
  rows: string[][]
  workload?: boolean
}

export async function staffTablePdf(input: StaffTable) {
  if (!input.rows.length) throw new Error('ไม่มีรายชื่อสำหรับพิมพ์')
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
  await applyThaiFonts(doc)
  const logo = await loadImageDataUrl(input.schoolLogoUrl, 200, .85)
  const width = doc.internal.pageSize.getWidth()
  const margin = 14
  const textWidth = width - 2 * margin
  doc.setFont('THSarabunNew', 'bold').setFontSize(18)
  const school = doc.splitTextToSize(scheduleSchoolName(input.schoolName), textWidth) as string[]
  doc.setFont('THSarabunNew', 'normal').setFontSize(16)
  const title = doc.splitTextToSize(input.title, textWidth) as string[]
  const schoolY = logo ? 35 : 17
  const titleY = schoolY + school.length * 7.5
  const tableY = titleY + title.length * 7
  doc.setLineHeightFactor(1.2)
  autoTable(doc, {
    head: [input.headers], body: input.rows, theme: 'grid',
    startY: tableY, showHead: 'everyPage', rowPageBreak: 'avoid',
    margin: { top: tableY, left: margin, right: margin, bottom: input.workload ? 45 : 18 },
    styles: {
      font: 'THSarabunNew', fontSize: 14, textColor: 0, lineColor: 75, lineWidth: .18,
      cellPadding: { top: 1.4, bottom: 1.4, left: 2, right: 2 },
      minCellHeight: 9, overflow: 'linebreak', valign: 'middle',
    },
    headStyles: { fontStyle: 'bold', halign: 'center', fillColor: 242, textColor: 0 },
    columnStyles: Object.fromEntries(input.widths.map((cellWidth, index) => [
      index, { cellWidth, halign: index === 0 || (input.workload && index === 2) ? 'center' : 'left' },
    ])),
    willDrawPage: () => {
      if (logo) doc.addImage(logo, 'JPEG', width / 2 - 8, 11, 16, 16)
      doc.setTextColor(0).setFont('THSarabunNew', 'bold').setFontSize(18)
      doc.text(school, width / 2, schoolY, { align: 'center' })
      doc.setFont('THSarabunNew', 'normal').setFontSize(16)
      doc.text(title, width / 2, titleY, { align: 'center' })
    },
  })
  const pages = doc.getNumberOfPages()
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page)
    doc.setFont('THSarabunNew', 'normal').setFontSize(12).setTextColor(0)
    doc.text(`หน้า ${page} / ${pages}`, width - margin, 288, { align: 'right' })
  }
  return { doc, end: (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY }
}

type StaffRow = { prefix: string; full_name: string; position: string; username: string | null }

export async function buildStaffPdf(schoolName: string, people: StaffRow[]) {
  const { doc } = await staffTablePdf({
    schoolName, title: 'รายชื่อบุคลากร', headers: ['ลำดับ', 'ชื่อ-นามสกุล', 'ตำแหน่ง', 'ชื่อผู้ใช้ (User)'],
    widths: [16, 69, 48, 49],
    rows: people.map((person, index) => [
      String(index + 1), `${person.prefix || ''}${person.full_name || ''}`.trim(),
      person.position || '-', person.username || '-',
    ]),
  })
  return { blob: doc.output('blob'), fileName: 'รายชื่อบุคลากร.pdf' }
}
