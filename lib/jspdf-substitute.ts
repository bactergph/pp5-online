import {appendDocumentNote} from './jspdf-document-note'
import {levelPeriodTimes,hasPeriodProfiles} from '@/lib/schedule-period-profiles'
import {scheduleSchoolName} from '@/lib/schedule-school-name'
import {jsPDF} from 'jspdf'
import autoTable from 'jspdf-autotable'
import {applyThaiFonts,loadImageDataUrl} from '@/lib/jspdf-thai-font'
import {periodTimeLabel,type PeriodTimeRow} from '@/lib/schedule-helpers'

export type SubstitutePdfInput={
  schoolName:string;logoUrl?:string|null;date:string;year:number;term:string
  note?:string|null;academicHead:string;director:string;times:PeriodTimeRow[]
  teachers:{id:string;prefix:string;full_name:string}[];teacherNames?:Record<string,string>
  entries:{absent_teacher_id:string;period:number;room_label:string|null;subject_label:string|null;substitute_teacher_id:string|null;leave_type:string;note:string|null}[]
}

/** One daily table, grouped by absent teacher. Long documents continue safely. */
export async function buildSubstitutePdf(input:SubstitutePdfInput){
  if(!input.entries.length)throw Error('ยังไม่มีรายการสอนแทนที่บันทึกไว้')
  const doc=new jsPDF({orientation:'landscape',unit:'mm',format:'a4',compress:true})
  doc.setLineHeightFactor(1.08)
  await applyThaiFonts(doc)
  const logo=await loadImageDataUrl(input.logoUrl)
  const names=new Map([...input.teachers.map(t=>[t.id,`${t.prefix||''}${t.full_name}`] as const),...Object.entries(input.teacherNames||{})])
  const date=new Intl.DateTimeFormat('th-TH',{dateStyle:'long',timeZone:'Asia/Bangkok'}).format(new Date(input.date+'T12:00:00+07:00'))
  const width=doc.internal.pageSize.getWidth(),height=doc.internal.pageSize.getHeight(),margin=14,content=width-margin*2
  const drawnHeaders=new Set<number>()
  const teacherIds=[...new Set(input.entries.map(entry=>entry.absent_teacher_id))].sort((a,b)=>(names.get(a)||'').localeCompare(names.get(b)||'','th'))
  const text=(value:string|string[],x:number,y:number,size=16,bold=false,center=false)=>{
    doc.setFont('THSarabunNew',bold?'bold':'normal');doc.setFontSize(size);doc.setTextColor(0)
    doc.text(value,x,y,{align:center?'center':'left',lineHeightFactor:1.15})
  }
  {
    const clockLabel=(entry:SubstitutePdfInput['entries'][number])=>periodTimeLabel(levelPeriodTimes(input.times,entry.room_label||''),entry.period)
    const entries=[...input.entries].sort((a,b)=>teacherIds.indexOf(a.absent_teacher_id)-teacherIds.indexOf(b.absent_teacher_id)||(hasPeriodProfiles(input.times)?clockLabel(a).localeCompare(clockLabel(b)):a.period-b.period)||(a.room_label||'').localeCompare(b.room_label||'','th'))
    const signatureWidth=content
    const detailWeights=[43,12,27,23,49,48,38,29]
    const detailSum=detailWeights.reduce((sum,value)=>sum+value,0)
    const widths=detailWeights.map(value=>value/detailSum*content)
    widths[widths.length-1]=content-widths.slice(0,-1).reduce((sum,value)=>sum+value,0)
    doc.setFont('THSarabunNew','bold');doc.setFontSize(18)
    const schoolLines=doc.splitTextToSize(scheduleSchoolName(input.schoolName),logo?content-34:content) as string[]
    doc.setFontSize(15)
    const teacherLines=doc.splitTextToSize(`ครูที่ลา ${teacherIds.length} คน: ${teacherIds.map(id=>names.get(id)||'ไม่ระบุชื่อ').join(', ')}`,content) as string[]
    const schoolY=16,titleY=schoolY+(schoolLines.length-1)*7+7
    const teacherY=titleY+16,tableTop=teacherY+teacherLines.length*6+4
    doc.setFont('THSarabunNew','normal');doc.setFontSize(15)
    doc.setFontSize(14)
    const signerWidth=signatureWidth*0.46
    const signerLines=Math.max(...[input.academicHead,input.director].map(name=>(doc.splitTextToSize(`(${name||'........................................................'})`,signerWidth) as string[]).length))
    const signerLineHeight=14*1.15*25.4/72
    const signatureHeight=6+signerLines*signerLineHeight+9
    const blockHeight=signatureHeight
    const signatureGap=10,bottomLimit=height-15,bodyBottom=bottomLimit-blockHeight-signatureGap
    const drawHeader=()=>{
      const page=doc.getCurrentPageInfo().pageNumber
      if(drawnHeaders.has(page))return
      drawnHeaders.add(page)
      if(logo)doc.addImage(logo,'JPEG',margin,9,14,14)
      text(schoolLines,width/2,schoolY,18,true,true)
      text('บันทึกการจัดครูเข้าสอนแทน',width/2,titleY,18,true,true)
      text(`ประจำวันที่ ${date}     ภาคเรียนที่ ${input.term} ปีการศึกษา ${input.year}`,width/2,titleY+7,15,false,true)
      doc.setDrawColor(65);doc.setLineWidth(0.25);doc.line(margin,titleY+11,width-margin,titleY+11)
      text(teacherLines,margin,teacherY,15,true)
      text(`รวมคาบสอนแทน ${entries.length} คาบ`,margin,tableTop-2,13)
    }
    drawHeader()
    autoTable(doc,{
      // Keep the table and its closing block together; continued pages repeat the header.
      startY:tableTop,margin:{top:tableTop,bottom:height-bodyBottom,left:margin,right:margin},
      head:[['ชื่อครูที่ลา','คาบ','เวลา','ชั้น / ห้อง','รายวิชา / กิจกรรม','ครูผู้สอนแทน','หมายเหตุ','ลงชื่อ']],
      body:entries.map((entry,i)=>[i===0||entries[i-1].absent_teacher_id!==entry.absent_teacher_id?names.get(entry.absent_teacher_id)||'ไม่ระบุชื่อ':'',String(entry.period),clockLabel(entry).replaceAll('–','-'),entry.room_label||'-',entry.subject_label||'-',names.get(entry.substitute_teacher_id||'')||'ยังไม่กำหนดครู',(entry.note?.length||0)>180?`ดูหมายเหตุเพิ่มเติมข้อ ${i+1}`:entry.note||'','']),
      theme:'grid',showHead:'everyPage',rowPageBreak:'avoid',
      styles:{font:'THSarabunNew',fontSize:entries.length>=8?13:14,textColor:0,fillColor:255,lineColor:80,lineWidth:0.18,cellPadding:{top:0.6,bottom:0.6,left:1.6,right:1.6},minCellHeight:entries.length>=10?8:entries.length>=8?9:10.5,valign:'middle',overflow:'linebreak'},
      headStyles:{fontStyle:'bold',fillColor:242,textColor:0,halign:'center'},alternateRowStyles:{fillColor:255},
      columnStyles:Object.fromEntries(widths.map((cellWidth,i)=>[i,{cellWidth,...([1,2,3,7].includes(i)?{halign:'center' as const}:{})}])),
      willDrawCell:data=>{if(data.section==='body'&&data.column.index===0&&!data.cell.text.join('').trim()&&data.cell.y===tableTop+(data.table.head[0]?.height||0))data.cell.text=doc.splitTextToSize(names.get(entries[data.row.index].absent_teacher_id)||'ไม่ระบุชื่อ',widths[0]-3.2)},
      didDrawPage:drawHeader,
    })
    const lastY=(doc as jsPDF&{lastAutoTable?:{finalY:number}}).lastAutoTable?.finalY||tableTop
    let contentY=lastY
    for(const [i,entry] of entries.entries()){
      if((entry.note?.length||0)<=180)continue
      let notesY=contentY+8
      if(notesY+8>bodyBottom){doc.addPage();drawHeader();notesY=tableTop+4}
      text(`หมายเหตุเพิ่มเติมข้อ ${i+1} - คาบ ${entry.period} / ${entry.room_label||'-'}`,margin,notesY,14,true);notesY+=6
      doc.setFont('THSarabunNew','normal');doc.setFontSize(14)
      for(const line of doc.splitTextToSize(entry.note!,content) as string[]){
        if(notesY+2>bodyBottom){doc.addPage();drawHeader();notesY=tableTop+4}
        text(line,margin,notesY,14);contentY=notesY+2;notesY+=6
      }
    }
    contentY=appendDocumentNote(doc,input.note,{y:contentY,top:tableTop,bottom:bodyBottom,left:margin,width:content,header:drawHeader})
    let blockTop=contentY+signatureGap
    if(blockTop+blockHeight>bottomLimit+0.01){doc.addPage();drawHeader();blockTop=tableTop+6}
    const signatureY=blockTop
    doc.setFont('THSarabunNew','normal');doc.setFontSize(15)
    let signLine='ลงชื่อ '
    while(signLine.length<46&&doc.getTextWidth(`${signLine}.`)<=signerWidth-1)signLine+='.'
    const signature=(center:number,y:number,name:string,role:string,maxWidth:number)=>{
      text(signLine,center,y,15,false,true)
      doc.setFontSize(14)
      const lines=doc.splitTextToSize(`(${name||'........................................................'})`,maxWidth) as string[]
      text(lines,center,y+6,14,false,true)
      const roleY=y+6+lines.length*signerLineHeight+1
      text(role,center,roleY,14,false,true);text(`วันที่ ${date}`,center,roleY+6,14,false,true)
    }
    signature(margin+signatureWidth*0.27,signatureY,input.academicHead,'หัวหน้าวิชาการ',signerWidth)
    signature(margin+signatureWidth*0.73,signatureY,input.director,'ผู้อำนวยการสถานศึกษา',signerWidth)
  }
  for(let page=1;page<=doc.getNumberOfPages();page++){
    doc.setPage(page)
    text(`หน้า ${page} / ${doc.getNumberOfPages()}`,width-margin-15,height-8,11)
  }
  const teacherLabel=teacherIds.length===1?`-${names.get(teacherIds[0])||'ครูเจ้าของคาบ'}`:'-ทั้งหมด'
  return {blob:doc.output('blob'),fileName:`บันทึกการสอนแทน-${input.date}${teacherLabel}.pdf`.replace(/[\\/:*?"<>|]/g,'-')}
}
