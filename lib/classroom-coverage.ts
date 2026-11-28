import {documentFooterNote} from './document-footer-note'
import type {SubstituteBusy} from './substitute-roster'

export const COVERAGE_BANDS=[{id:'kindergarten',label:'อนุบาล 1–3'},{id:'primary-lower',label:'ป.1–ป.3'},{id:'primary-upper',label:'ป.4–ป.6'},{id:'secondary-lower',label:'ม.1–ม.3'},{id:'secondary-upper',label:'ม.4–ม.6'}] as const
export type CoverageBand=typeof COVERAGE_BANDS[number]['id']
export type CoverageRow={roomId:string;roomLabel:string;teacherId:string;teacherName:string}
export type CoverageDocument={id:string;date:string;band:CoverageBand;revision:number;note?:string;absent:{id:string;name:string}[];rows:CoverageRow[]}
export type CoverageDraft=Pick<CoverageDocument,'date'|'band'|'note'>&{absentIds:string[];rows:{roomId:string;teacherId:string}[]}
export function coverageBand(level:string):CoverageBand|null{
  const match=level.replace(/\s/g,'').match(/^(อ|ป|ม)\.?([1-6])/)
  if(!match)return null
  if(match[1]==='อ')return Number(match[2])<=3?'kindergarten':null
  return `${match[1]==='ป'?'primary':'secondary'}-${Number(match[2])<=3?'lower':'upper'}` as CoverageBand
}
export function validateCoverageScope(date:string,term:number){
  if(![1,2].includes(term)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('วันที่หรือภาคเรียนไม่ถูกต้อง')
}
export function prepareCoverage(draft:CoverageDraft,teachers:{id:string;name:string}[],rooms:{id:string;label:string}[],previous?:CoverageDocument):Omit<CoverageDocument,'id'|'revision'>{
  validateCoverageScope(draft.date,1)
  if(!COVERAGE_BANDS.some(b=>b.id===draft.band)||!Array.isArray(draft.absentIds)||!draft.absentIds.length||draft.absentIds.length>500||new Set(draft.absentIds).size!==draft.absentIds.length||!Array.isArray(draft.rows)||!draft.rows.length||draft.rows.length>500)throw Error('กรุณาเลือกครูที่ไม่อยู่ ช่วงชั้น และห้องที่ต้องดูแล')
  const names=new Map(teachers.map(t=>[t.id,t.name])),roomNames=new Map(rooms.map(r=>[r.id,r.label]))
  const absent=draft.absentIds.map(id=>{const name=previous?.absent.find(t=>t.id===id)?.name||names.get(id);if(!name)throw Error('ไม่พบครูที่ไม่อยู่ในโรงเรียนนี้');return {id,name}})
  const used=new Set<string>()
  const rows=draft.rows.map(row=>{
    const old=previous?.rows.find(r=>r.roomId===row.roomId),roomLabel=old?.roomLabel||roomNames.get(row.roomId)
    const teacherName=(old?.teacherId===row.teacherId?old.teacherName:undefined)||names.get(row.teacherId)
    if(used.has(row.roomId)||!roomLabel||coverageBand(roomLabel)!==draft.band)throw Error('ห้องซ้ำหรือไม่อยู่ในช่วงชั้นที่เลือก')
    if(!teacherName||draft.absentIds.includes(row.teacherId))throw Error('กรุณาเลือกครูดูแลให้ครบ และไม่เลือกครูที่แจ้งว่าไม่อยู่')
    used.add(row.roomId);return {roomId:row.roomId,teacherId:row.teacherId,roomLabel,teacherName}
  }).sort((a,b)=>a.roomLabel.localeCompare(b.roomLabel,'th',{numeric:true}))
  if(rooms.some(room=>coverageBand(room.label)===draft.band&&!used.has(room.id)))throw Error('กรุณาเลือกครูดูแลให้ครบทุกห้องในช่วงชั้น')
  return {date:draft.date,band:draft.band,note:documentFooterNote(draft.note),absent,rows}
}
export function validateCoverageDocuments(value:unknown){
  if(value===undefined)return
  const invalid=()=>{throw Error('ข้อมูลเอกสารดูแลประจำชั้นในไฟล์ไม่ถูกต้อง')}
  if(!Array.isArray(value)||value.length>5000)return invalid()
  const ids=new Set<string>(),dates=new Set<string>()
  const text=(v:unknown)=>typeof v==='string'&&!!v.trim()&&v.length<=500
  for(const raw of value){
    if(!raw||typeof raw!=='object')return invalid()
    const doc=raw as CoverageDocument,key=`${doc.date}:${doc.band}`
    if(!text(doc.id)||ids.has(doc.id)||dates.has(key)||!Number.isSafeInteger(doc.revision)||doc.revision<1||!Array.isArray(doc.absent)||!Array.isArray(doc.rows)||doc.absent.some(t=>!t||!text(t.id)||!text(t.name))||doc.rows.some(r=>!r||!text(r.roomId)||!text(r.roomLabel)||!text(r.teacherId)||!text(r.teacherName)))return invalid()
    prepareCoverage({date:doc.date,band:doc.band,note:doc.note,absentIds:doc.absent.map(t=>t.id),rows:doc.rows},[...doc.absent,...doc.rows.map(r=>({id:r.teacherId,name:r.teacherName}))],doc.rows.map(r=>({id:r.roomId,label:r.roomLabel})))
    ids.add(doc.id);dates.add(key)
  }
}
export function coverageWarnings(teacherId:string,roomId:string,rows:{roomId:string;teacherId:string}[],busy:SubstituteBusy[]){
  return [...new Set([
    ...busy.filter(b=>b.teacherId===teacherId).map(b=>`${b.kind==='block'?'ล็อกไม่ว่าง':b.kind==='activity'?'กิจกรรม':'ติดสอน'} ${b.start_time&&b.end_time?`${b.start_time}–${b.end_time}`:`คาบ ${b.period}`} · ${[b.label,b.roomLabel].filter(Boolean).join(' · ')}`),
    ...rows.filter(r=>r.roomId!==roomId&&r.teacherId===teacherId).map(()=> 'ดูแลห้องอื่นทั้งวันด้วย'),
  ])]
}
