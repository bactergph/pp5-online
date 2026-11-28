'use client'

import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { applyThaiFonts } from '@/lib/jspdf-thai-font'

export { applyThaiFonts }

export type NameListPdfStudent = {
  student_number: number
  student_code: string | null
  prefix: string | null
  first_name: string
  last_name: string
  gender?: string | null
  status?: string | null
}

export type NameListPdfInput = {
  schoolName: string
  yearBe: number
  classroomLabel: string
  students: NameListPdfStudent[]
  withScoreTable?: boolean
  scoreColumns?: number
  orientation?: 'portrait' | 'landscape'
  semester?: string
  subjectName?: string
}

function nameListFileName(classroomLabel: string, yearBe: number) {
  const safeClass = classroomLabel.replace(/[\\/:*?"<>|]+/g, '-')
  return `รายชื่อ_${safeClass}_ปี${yearBe}.pdf`
}

/** สร้าง PDF รายชื่อนักเรียนด้วย jsPDF ที่เครื่องผู้ใช้ — คืน Blob ใส่คิวได้ */
export async function buildStudentNameListPdfBlob(input: NameListPdfInput) {
  if (!input.students.length) throw Error('ห้องนี้ยังไม่มีรายชื่อนักเรียน')
  const scores = input.withScoreTable === true
  const count = input.scoreColumns ?? 10
  if (scores && (!Number.isInteger(count) || count < 5 || count > 25)) throw Error('จำนวนช่องคะแนนต้องอยู่ระหว่าง 5 ถึง 25 ช่อง')
  const doc = new jsPDF({ orientation: input.orientation || 'portrait', unit: 'mm', format: 'a4', compress: true })
  await applyThaiFonts(doc)
  const width=doc.internal.pageSize.getWidth(), height=doc.internal.pageSize.getHeight(), margin=scores?10:12, content=width-margin*2
  const text=(value:string|string[],x:number,y:number,size=16,bold=false,center=false)=>{doc.setFont('THSarabunNew',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(0);doc.text(value,x,y,{align:center?'center':'left',lineHeightFactor:1.15})}
  doc.setFont('THSarabunNew','bold');doc.setFontSize(20)
  const schoolLines=doc.splitTextToSize(input.schoolName||'โรงเรียน',content) as string[]
  const schoolY=17,titleY=schoolY+(schoolLines.length-1)*8+9
  const title='บัญชีรายชื่อนักเรียน'
  const tableY=titleY+20
  const headers=new Set<number>()
  const header=()=>{const page=doc.getCurrentPageInfo().pageNumber;if(headers.has(page))return;headers.add(page)
    text(schoolLines,width/2,schoolY,20,true,true);text(title,width/2,titleY,20,true,true)
    text('ชั้น '+input.classroomLabel+'     '+(input.semester?'ภาคเรียนที่ '+input.semester+'     ':'')+'ปีการศึกษา '+input.yearBe,width/2,titleY+7,16,false,true)
  }
  header()
  // Grow each writing column by 30% relative to the previous A4 layout.
  // Rebalance the identity columns; long names wrap instead of being clipped.
  const previousNameWidth=input.orientation==='landscape'?88:70
  const scoreWidth=(width-24-12-24-previousNameWidth)/count*1.3
  const numberWidth=12,codeWidth=scores?22:24
  const nameWidth=content-numberWidth-codeWidth-(scores?scoreWidth*count:0)
  // Fit a normal class of up to 50 pupils on one sheet without narrowing tick cells.
  const rowHeight=Math.min(8,(height-18-tableY-9)/Math.min(input.students.length,input.orientation==='landscape'?30:50))
  const bodyFont=Math.min(12,(rowHeight-.5)*72/25.4/1.15)
  doc.setLineHeightFactor(1.15)
  autoTable(doc,{
    startY:tableY,margin:{left:margin,right:margin,top:tableY,bottom:16},theme:'grid',showHead:'everyPage',rowPageBreak:'avoid',
    head:[['เลขที่','รหัสนักเรียน','ชื่อ–นามสกุล',...(scores?Array(count).fill(''):[])]],
    body:[...input.students].sort((a,b)=>(a.student_number||0)-(b.student_number||0)).map(student=>[
      String(student.student_number||''),student.student_code||'',
      [(student.prefix||'')+student.first_name,student.last_name].filter(Boolean).join(' '),...(scores?Array(count).fill(''):[]),
    ]),
    styles:{font:'THSarabunNew',fontSize:bodyFont,textColor:0,lineColor:90,lineWidth:.18,fillColor:255,cellPadding:{top:.2,bottom:.2,left:1.1,right:1.1},minCellHeight:rowHeight,valign:'middle',overflow:'linebreak'},
    headStyles:{fontStyle:'bold',fontSize:12,fillColor:248,textColor:0,halign:'center',minCellHeight:9},
    columnStyles:{0:{cellWidth:numberWidth,halign:'center'},1:{cellWidth:codeWidth,halign:'center'},2:{cellWidth:nameWidth},...Object.fromEntries(Array.from({length:scores?count:0},(_,i)=>[i+3,{cellWidth:scoreWidth,halign:'center'}]))},
    didDrawPage:header,
    didParseCell:data=>{if(data.section==='body'&&data.column.index===2){
      doc.setFont('THSarabunNew','normal');doc.setFontSize(bodyFont)
      const textWidth=doc.getTextWidth(data.cell.text.join(' '))
      data.cell.styles.fontSize=Math.max(8,Math.min(bodyFont,bodyFont*(nameWidth-2.2)/Math.max(textWidth,1)))
    }},
  })
  for(let page=1;page<=doc.getNumberOfPages();page++){doc.setPage(page);text('จำนวนนักเรียน '+input.students.length+' คน',margin,height-9,12);text('หน้า '+page+' / '+doc.getNumberOfPages(),width-margin-10,height-9,12,false,true)}
  const fileName = nameListFileName(input.classroomLabel,input.yearBe).replace('.pdf',scores?'_ตารางคะแนน.pdf':'.pdf')
  const blob = doc.output('blob')
  return { blob, fileName }
}

/** ดาวน์โหลดทันที (ไม่ผ่านคิว) */
export async function buildStudentNameListPdf(input: NameListPdfInput) {
  const { blob, fileName } = await buildStudentNameListPdfBlob(input)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
  return fileName
}
