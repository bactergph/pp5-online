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
  const count = input.scoreColumns ?? 20
  if (scores && (!Number.isInteger(count) || count < 5 || count > 25)) throw Error('จำนวนช่องคะแนนต้องอยู่ระหว่าง 5 ถึง 25 ช่อง')
  const doc = new jsPDF({ orientation: input.orientation || 'portrait', unit: 'mm', format: 'a4', compress: true })
  await applyThaiFonts(doc)
  const width=doc.internal.pageSize.getWidth(), height=doc.internal.pageSize.getHeight(), margin=14, content=width-margin*2
  const text=(value:string|string[],x:number,y:number,size=16,bold=false,center=false)=>{doc.setFont('THSarabunNew',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(0);doc.text(value,x,y,{align:center?'center':'left',lineHeightFactor:1.15})}
  doc.setFont('THSarabunNew','bold');doc.setFontSize(18)
  const schoolLines=doc.splitTextToSize(input.schoolName||'โรงเรียน',content) as string[]
  const schoolY=17,titleY=schoolY+(schoolLines.length-1)*7+8
  const title=scores?'บัญชีรายชื่อนักเรียนและแบบบันทึกคะแนน':'บัญชีรายชื่อนักเรียน'
  doc.setFont('THSarabunNew','normal');doc.setFontSize(15)
  const subjectLines=scores?doc.splitTextToSize('รายวิชา '+(input.subjectName?.trim()||'................................................................................................'),content) as string[]:[]
  const tableY=titleY+17+(scores?subjectLines.length*6+3:0)
  const headers=new Set<number>()
  const header=()=>{const page=doc.getCurrentPageInfo().pageNumber;if(headers.has(page))return;headers.add(page)
    text(schoolLines,width/2,schoolY,18,true,true);text(title,width/2,titleY,18,true,true)
    text('ชั้น '+input.classroomLabel+'     '+(input.semester?'ภาคเรียนที่ '+input.semester+'     ':'')+'ปีการศึกษา '+input.yearBe,width/2,titleY+7,16,false,true)
    if(scores)text(subjectLines,margin,titleY+15,15)
  }
  header()
  const nameWidth=scores?(input.orientation==='landscape'?80:65):content-35
  const scoreWidth=(content-12-23-nameWidth)/count
  autoTable(doc,{
    startY:tableY,margin:{left:margin,right:margin,top:tableY,bottom:16},theme:'grid',showHead:'everyPage',rowPageBreak:'avoid',
    head:[['เลขที่','รหัสนักเรียน','ชื่อ–นามสกุล',...(scores?Array(count).fill(''):[])]],
    body:[...input.students].sort((a,b)=>(a.student_number||0)-(b.student_number||0)).map(student=>[
      String(student.student_number||''),student.student_code||'',
      [(student.prefix||'')+student.first_name,student.last_name].filter(Boolean).join(' '),...(scores?Array(count).fill(''):[]),
    ]),
    styles:{font:'THSarabunNew',fontSize:14,textColor:0,lineColor:70,lineWidth:.18,fillColor:255,cellPadding:{top:.4,bottom:.4,left:1.4,right:1.4},minCellHeight:6.5,valign:'middle',overflow:'linebreak'},
    headStyles:{fontStyle:'bold',fillColor:245,textColor:0,halign:'center',minCellHeight:scores?11:8},
    columnStyles:{0:{cellWidth:12,halign:'center'},1:{cellWidth:23,halign:'center'},2:{cellWidth:nameWidth},...Object.fromEntries(Array.from({length:scores?count:0},(_,i)=>[i+3,{cellWidth:scoreWidth,halign:'center'}]))},
    didDrawPage:header,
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
