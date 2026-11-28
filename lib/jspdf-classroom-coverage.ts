import {appendDocumentNote} from './jspdf-document-note'
import {jsPDF} from 'jspdf'
import autoTable from 'jspdf-autotable'
import {applyThaiFonts,loadImageDataUrl} from './jspdf-thai-font'
import {scheduleSchoolName} from './schedule-school-name'
import {COVERAGE_BANDS,type CoverageDocument} from './classroom-coverage'

export async function buildClassroomCoveragePdf(input:{document:CoverageDocument;schoolName:string;logoUrl?:string|null;year:number;term:string;academicHead:string;director:string}){
  const record=input.document
  if(!record.rows.length)throw Error('ยังไม่มีห้องที่บันทึกไว้')
  const doc=new jsPDF({orientation:'portrait',unit:'mm',format:'a4',compress:true})
  await applyThaiFonts(doc)
  const logo=await loadImageDataUrl(input.logoUrl),margin=14,width=210,content=182
  const text=(value:string|string[],x:number,y:number,size=16,bold=false,center=false)=>{doc.setFont('THSarabunNew',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(0);doc.text(value,x,y,{align:center?'center':'left',lineHeightFactor:1.15})}
  const wrap=(value:string,size:number,w=content)=>{doc.setFont('THSarabunNew','normal');doc.setFontSize(size);return doc.splitTextToSize(value,w) as string[]}
  const date=new Intl.DateTimeFormat('th-TH',{dateStyle:'long',timeZone:'Asia/Bangkok'}).format(new Date(record.date+'T12:00:00+07:00'))
  const school=wrap(scheduleSchoolName(input.schoolName),18,logo?content-34:content)
  const absent=wrap(`ครูที่ไม่อยู่ ${record.absent.length} คน: ${record.absent.map(t=>t.name).join(', ')}`,14)
  const titleY=18+school.length*7,absentY=titleY+23,tableY=absentY+absent.length*5.7+4
  const signerNames=[input.academicHead,input.director].map(name=>wrap(`(${name||'................................................'})`,14,80))
  const signerHeight=20+Math.max(...signerNames.map(lines=>lines.length))*5.7
  const headers=new Set<number>()
  const header=()=>{const page=doc.getCurrentPageInfo().pageNumber;if(headers.has(page))return;headers.add(page)
    if(logo)doc.addImage(logo,'JPEG',margin,10,14,14)
    text(school,width/2,18,18,true,true)
    text('บันทึกการจัดครูดูแลประจำชั้นทั้งวัน',width/2,titleY,18,true,true)
    text(`${COVERAGE_BANDS.find(b=>b.id===record.band)?.label||''} · วันที่ ${date}`,width/2,titleY+7,15,false,true)
    text(`ภาคเรียนที่ ${input.term} ปีการศึกษา ${input.year}`,width/2,titleY+14,14,false,true)
    doc.setDrawColor(65);doc.setLineWidth(.25);doc.line(margin,titleY+18,width-margin,titleY+18)
    text(absent,margin,absentY,14)
  }
  header()
  autoTable(doc,{startY:tableY,margin:{left:margin,right:margin,top:tableY,bottom:signerHeight+25},theme:'grid',showHead:'everyPage',rowPageBreak:'avoid',head:[['ระดับชั้น / ห้อง','ครูเข้าดูแลประจำชั้นทั้งวัน']],body:record.rows.map(row=>[row.roomLabel,row.teacherName]),styles:{font:'THSarabunNew',fontSize:16,textColor:0,lineColor:80,lineWidth:.18,cellPadding:2.2,minCellHeight:12,valign:'middle',overflow:'linebreak'},headStyles:{fontStyle:'bold',fillColor:242,textColor:0,halign:'center'},alternateRowStyles:{fillColor:255},columnStyles:{0:{cellWidth:48,halign:'center'},1:{cellWidth:134}},didDrawPage:header})
  const end=(doc as jsPDF&{lastAutoTable:{finalY:number}}).lastAutoTable.finalY
  const noteY=appendDocumentNote(doc,record.note,{y:end,top:tableY,bottom:297-signerHeight-25,left:margin,width:content,header})
  const signY=noteY+15
  signerNames.forEach((lines,index)=>{const x=margin+content*(index===0?.25:.75);text('ลงชื่อ ................................................',x,signY,15,false,true);text(lines,x,signY+7,14,false,true);text(index===0?'หัวหน้าวิชาการ':'ผู้อำนวยการสถานศึกษา',x,signY+7+lines.length*5.7,14,false,true)})
  for(let page=1;page<=doc.getNumberOfPages();page++){doc.setPage(page);text(`หน้า ${page} / ${doc.getNumberOfPages()}`,width-margin-18,289,11)}
  return {blob:doc.output('blob'),fileName:`ครูดูแลประจำชั้น-${record.date}-${record.band}.pdf`}
}
