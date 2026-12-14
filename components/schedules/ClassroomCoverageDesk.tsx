'use client'

import {savedRecordPage,SAVED_RECORD_PAGE_SIZE,type SavedRecordPageSize} from '@/lib/saved-record-page'
import SavedRecordPagination from './SavedRecordPagination'
import {useCallback,useEffect,useRef,useState} from 'react'
import {FiArrowLeft,FiPlus,FiDownload,FiEdit2,FiTrash2,FiUsers,FiSave,FiChevronDown,FiX} from 'react-icons/fi'
import {useScheduleGuard,useScheduleOperations,useScheduleServices} from './ScheduleServices'
import {COVERAGE_BANDS,coverageBand,coverageWarnings,prepareCoverage,type CoverageBand,type CoverageDocument,type CoverageDraft} from '@/lib/classroom-coverage'
import {buildClassroomCoveragePdf} from '@/lib/jspdf-classroom-coverage'
import {directorDisplayName} from '@/lib/school-director'
import type {SubstituteBusy} from '@/lib/substitute-roster'
import './substitute-roster.css'

const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
type Teacher={id:string;prefix:string;full_name:string;homeroomLevel?:string|null}
const teacherName=(t:Teacher)=>`${t.prefix||''}${t.full_name}`
const dateLabel=(date:string)=>new Intl.DateTimeFormat('th-TH',{dateStyle:'long',timeZone:'Asia/Bangkok'}).format(new Date(date+'T12:00:00+07:00'))
const blank=():CoverageDraft=>({date:today(),band:'primary-lower',absentIds:[],rows:[]})

export default function ClassroomCoverageDesk({onBack,initialScope,backLabel='กลับตารางสอนแทน'}:{onBack:()=>void;initialScope?:{year:string;term:number;date:string};backLabel?:string}){
  const ops=useScheduleOperations(),{local}=useScheduleServices()
  const [years,setYears]=useState<{id:string;year_be:number;is_active:boolean}[]>([]),[teachers,setTeachers]=useState<Teacher[]>([])
  const [year,setYear]=useState(''),[term,setTerm]=useState(1),[rooms,setRooms]=useState<{id:string;label:string}[]>([])
  const [documents,setDocuments]=useState<CoverageDocument[]>([]),[draft,setDraft]=useState<CoverageDraft>(()=>({...blank(),date:initialScope?.date||today()})),[original,setOriginal]=useState<CoverageDocument|null>(null)
  const [editing,setEditing]=useState(false),[dirty,setDirty]=useState(false),[working,setWorking]=useState(''),[loading,setLoading]=useState(true)
  const [historyPageSize,setHistoryPageSize]=useState<SavedRecordPageSize>(SAVED_RECORD_PAGE_SIZE)
  const [historyPage,setHistoryPage]=useState(1),[historySort,setHistorySort]=useState('newest')
  const [error,setError]=useState(''),[message,setMessage]=useState(''),[search,setSearch]=useState('')
  const [busy,setBusy]=useState<SubstituteBusy[]>([]),[availabilityNote,setAvailabilityNote]=useState(''),[availabilityKey,setAvailabilityKey]=useState('')
  const [download,setDownload]=useState<{url:string;fileName:string}|null>(null)
  const operation=useRef(false),scopeRequest=useRef(0)
  const disabled=loading||!!working
  useScheduleGuard(dirty,disabled)
  useEffect(()=>()=>{if(download)URL.revokeObjectURL(download.url)},[download])
  useEffect(()=>{const guard=(event:BeforeUnloadEvent)=>{if(dirty){event.preventDefault();event.returnValue=''}};window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard)},[dirty])
  useEffect(()=>{let active=true;void ops.fetchScheduleInit().then(data=>{if(!active)return;setYears(data.years);setTeachers(data.teachers);setTerm(initialScope?.term||data.defaultSemester);setYear(data.years.find(y=>y.id===initialScope?.year)?.id||data.years.find(y=>y.is_active)?.id||data.years[0]?.id||'');if(!data.years.length)setLoading(false)}).catch(e=>{if(active){setError(e instanceof Error?e.message:'โหลดข้อมูลไม่สำเร็จ');setLoading(false)}});return()=>{active=false}},[ops,initialScope])
  const reload=useCallback(async()=>{
    if(!year)return
    const ticket=++scopeRequest.current;setLoading(true);setError('')
    try{const [history,roomData]=await Promise.all([ops.fetchClassroomCoverage(year,term),ops.fetchScheduleClassrooms(year)])
      if(ticket!==scopeRequest.current)return
      setDocuments(history);setHistoryPage(1);setRooms(roomData.map(r=>({id:r.id,label:r.label})))
    }catch(e){if(ticket===scopeRequest.current)setError(e instanceof Error?e.message:'โหลดข้อมูลไม่สำเร็จ')}
    finally{if(ticket===scopeRequest.current)setLoading(false)}
  },[ops,year,term])
  useEffect(()=>{const counter=scopeRequest;let active=true;void Promise.resolve().then(()=>{if(!active)return;setDocuments([]);setRooms([]);setEditing(false);setDirty(false);void reload()});return()=>{active=false;counter.current++}},[reload])
  const dayKey=`${year}:${term}:${draft.date}`
  useEffect(()=>{
    if(!editing||!year||!draft.date)return
    let active=true
    void Promise.resolve().then(async()=>{if(!active)return;setAvailabilityKey('');setAvailabilityNote('กำลังตรวจตารางสอน…');setBusy([]);return ops.fetchSubstituteDay(draft.date,year,term)}).then(day=>{if(!active||!day)return;setBusy([...day.busy,...day.entries.filter(e=>e.substitute_teacher_id).map(e=>({teacherId:e.substitute_teacher_id!,period:e.period,kind:'lesson' as const,label:`สอนแทน · ${e.subject_label||''}`,roomLabel:e.room_label||'',start_time:e.start_time,end_time:e.end_time}))]);setAvailabilityNote(day.availability_warning||'');setAvailabilityKey(`${year}:${term}:${draft.date}`)}).catch(()=>{if(active){setAvailabilityNote('ตรวจเวลาว่างไม่ได้ กรุณาตรวจสอบกับครูก่อนบันทึก');setAvailabilityKey(`${year}:${term}:${draft.date}`)}})
    return()=>{active=false}
  },[ops,editing,year,term,draft.date])
  const bandRooms=rooms.filter(r=>coverageBand(r.label)===draft.band).sort((a,b)=>a.label.localeCompare(b.label,'th',{numeric:true}))
  // Keep saved rooms visible even when a room was later closed in timetable settings.
  const shownRooms=[...bandRooms,...(original?.rows||[]).filter(r=>!bandRooms.some(b=>b.id===r.roomId)).map(r=>({id:r.roomId,label:r.roomLabel}))].sort((a,b)=>a.label.localeCompare(b.label,'th',{numeric:true}))
  const names=Object.fromEntries([...teachers.map(t=>[t.id,teacherName(t)]),...(original?.absent||[]).map(t=>[t.id,t.name])])
  const options=teachers.filter(t=>!draft.absentIds.includes(t.id))
  const recommended=(t:Teacher)=>coverageBand(t.homeroomLevel||'')===draft.band||busy.some(b=>b.teacherId===t.id&&coverageBand(b.roomLabel||'')===draft.band)
  const otherRows=documents.filter(d=>d.date===draft.date&&d.id!==original?.id).flatMap(d=>d.rows)
  const warnings=(teacherId:string,roomId:string)=>coverageWarnings(teacherId,roomId,[...draft.rows,...otherRows],busy)
  function leave(){if(disabled)return;if(dirty&&!window.confirm('มีการแก้ไขที่ยังไม่บันทึก ต้องการออกโดยไม่บันทึกหรือไม่?'))return;onBack()}
  function begin(record?:CoverageDocument){
    if(disabled||dirty)return
    setOriginal(record||null);setDraft(record?{date:record.date,band:record.band,note:record.note||'',absentIds:record.absent.map(t=>t.id),rows:record.rows.map(r=>({roomId:r.roomId,teacherId:r.teacherId}))}:{...blank(),date:draft.date,band:COVERAGE_BANDS.find(b=>rooms.some(r=>coverageBand(r.label)===b.id))?.id||'primary-lower'})
    setEditing(true);setDirty(false);setSearch('');setError('');setMessage('')
  }
  function change(patch:Partial<CoverageDraft>){setDraft(d=>({...d,...patch}));setDirty(true);setMessage('')}
  function selectTeacher(roomId:string,teacherId:string){change({rows:[...draft.rows.filter(r=>r.roomId!==roomId),...(teacherId?[{roomId,teacherId}]:[])]})}
  async function save(){
    if(disabled||operation.current||availabilityKey!==dayKey)return
    try{
      if(shownRooms.some(r=>!draft.rows.some(row=>row.roomId===r.id&&row.teacherId)))throw Error('กรุณาเลือกครูดูแลให้ครบทุกห้องในช่วงชั้น')
      prepareCoverage(draft,teachers.map(t=>({id:t.id,name:teacherName(t)})),rooms,original||undefined)
      const flagged=draft.rows.filter(r=>warnings(r.teacherId,r.roomId).length)
      if((flagged.length||availabilityNote)&&!window.confirm(`${flagged.length?`พบ ${flagged.length} ห้องที่ครูมีภารกิจหรือดูแลห้องอื่นด้วย`:'ยังตรวจเวลาว่างไม่ได้'} ยังสามารถเลือกได้ ยืนยันบันทึกการจัดครูทั้งวันหรือไม่?`))return
      operation.current=true;setWorking('กำลังบันทึก…');setError('')
      const result=await ops.saveClassroomCoverage(year,term,draft,original?.id||null,original?.revision||0)
      if(result.error)throw Error(result.error)
      setDirty(false);setEditing(false);setMessage('บันทึกการจัดครูดูแลประจำชั้นแล้ว');await reload()
    }catch(e){setError(e instanceof Error?e.message:'บันทึกไม่สำเร็จ')}
    finally{operation.current=false;setWorking('')}
  }
  async function remove(record:CoverageDocument){
    if(disabled||dirty||operation.current||!window.confirm(`ลบเอกสาร ${COVERAGE_BANDS.find(b=>b.id===record.band)?.label} วันที่ ${dateLabel(record.date)}?`))return
    operation.current=true;setWorking('กำลังลบ…');setError('')
    try{const result=await ops.deleteClassroomCoverage(year,term,record.id,record.revision);if(result.error)throw Error(result.error);setMessage('ลบเอกสารแล้ว');await reload()}catch(e){setError(e instanceof Error?e.message:'ลบไม่สำเร็จ')}finally{operation.current=false;setWorking('')}
  }
  async function pdf(record:CoverageDocument){
    if(disabled||operation.current)return
    operation.current=true;setWorking('กำลังสร้าง PDF…');setError('');setDownload(null)
    try{
      const [context,latest]=await Promise.all([ops.fetchSubstitutePdfContext(),ops.fetchClassroomCoverage(year,term)])
      const savedDocument=latest.find(d=>d.id===record.id);if(!savedDocument)throw Error('เอกสารถูกลบแล้ว กรุณาโหลดรายการล่าสุด')
      const result=await buildClassroomCoveragePdf({document:savedDocument,schoolName:context.school?.name||'โรงเรียน',logoUrl:context.school?.logo_url,year:years.find(y=>y.id===year)?.year_be||0,term:String(term),academicHead:context.academicHead,director:directorDisplayName(context.school,''),bandSigners:context.bandSigners})
      const url=URL.createObjectURL(result.blob);setDownload({url,fileName:result.fileName})
      const a=document.createElement('a');a.href=url;a.download=result.fileName;document.body.appendChild(a);try{a.click()}finally{a.remove()}
    }catch(e){setError(e instanceof Error?e.message:'สร้าง PDF ไม่สำเร็จ')}finally{operation.current=false;setWorking('')}
  }
  const historyPagination=savedRecordPage([...documents].sort((a,b)=>(historySort==='oldest'?a.date.localeCompare(b.date):b.date.localeCompare(a.date))||a.band.localeCompare(b.band)||a.id.localeCompare(b.id)),historyPage,historyPageSize)
  return <div className="sub-roster sub-desk schedule-workspace coverage-desk">
    <header className="sub-roster-head"><div><button type="button" disabled={disabled} onClick={leave}><FiArrowLeft/>{backLabel}</button><h1>จัดครูดูแลประจำชั้นทั้งวัน</h1><p>สำหรับวันที่ครูไม่พอ · เลือกครูที่ไม่อยู่ เลือกช่วงชั้น แล้วกำหนดครูดูแลแต่ละห้อง</p></div><span className="sub-roster-storage">{local?'ข้อมูลในเครื่องนี้':'ข้อมูลของโรงเรียน'}</span></header>
    <div className="sub-roster-filters"><label>ปีการศึกษา<select value={year} disabled={disabled||dirty} onChange={e=>setYear(e.target.value)}>{years.map(y=><option key={y.id} value={y.id}>{y.year_be}</option>)}</select></label><label>ภาคเรียน<select value={term} disabled={disabled||dirty} onChange={e=>setTerm(Number(e.target.value))}><option value={1}>เทอม 1</option><option value={2}>เทอม 2</option></select></label><button type="button" className="sub-roster-primary" disabled={disabled||dirty||!year||!rooms.length} onClick={()=>begin()}><FiPlus/>จัดครูดูแลประจำชั้น</button></div>
    <p className="sub-desk-document-hint">เอกสารเฉพาะวันที่เลือก · ไม่เปลี่ยนครูประจำชั้นหรือตารางสอนปกติ</p>
    {error&&<p role="alert" className="sub-roster-error">{error} {!editing&&<button type="button" disabled={disabled} onClick={()=>void reload()}>โหลดใหม่</button>}</p>}
    {message&&<p role="status" className="sub-roster-notice">{message}</p>}
    {(loading||working)&&<p role="status">{working||'กำลังโหลดข้อมูล…'}</p>}
    {download&&<p><a href={download.url} download={download.fileName}>กดดาวน์โหลด PDF อีกครั้ง</a></p>}
    {editing&&<section className="sub-roster-saved coverage-editor" aria-label="แบบฟอร์มจัดครูดูแลประจำชั้น">
      <div className="sub-roster-section-head"><h2>{original?'แก้ไขเอกสาร':'รายการใหม่'}</h2><span role="status">{dirty?'มีการเปลี่ยนแปลง · ยังไม่บันทึก':original?'บันทึกแล้ว':'ยังไม่บันทึก'}</span></div>
      <label className="coverage-date">วันที่ดูแล<input type="date" value={draft.date} disabled={disabled||!!original} onChange={e=>change({date:e.target.value})}/></label>
      <div className="coverage-absence-row">
        <div className="coverage-picker-field"><h3>1. เลือกครูที่ไม่อยู่</h3>
          <details className="coverage-multiselect" onKeyDown={event=>{if(event.key==='Escape'){event.currentTarget.open=false;event.currentTarget.querySelector('summary')?.focus()}}}>
            <summary aria-label="เลือกครูที่ไม่อยู่" aria-disabled={disabled} onClick={event=>{if(disabled)event.preventDefault()}}><FiUsers aria-hidden="true"/><span>{draft.absentIds.length?`เลือกแล้ว ${draft.absentIds.length} คน`:'เลือกครูได้หลายคน'}</span><FiChevronDown aria-hidden="true"/></summary>
            <div className="coverage-picker-panel">
              <label className="sub-roster-search">ค้นหาครู<input type="search" placeholder="พิมพ์ชื่อครู" value={search} disabled={disabled} onChange={e=>setSearch(e.target.value)}/></label>
              <div className="coverage-absent-list">{teachers.filter(t=>teacherName(t).includes(search.trim())).map(t=><label key={t.id}><input type="checkbox" disabled={disabled} checked={draft.absentIds.includes(t.id)} onChange={e=>change({absentIds:e.target.checked?[...draft.absentIds,t.id]:draft.absentIds.filter(id=>id!==t.id),rows:e.target.checked?draft.rows.filter(r=>r.teacherId!==t.id):draft.rows})}/>{teacherName(t)}</label>)}</div>
              {!teachers.some(t=>teacherName(t).includes(search.trim()))&&<p role="status">ไม่พบครูที่ตรงกับคำค้น</p>}
              <button type="button" className="coverage-picker-done" onClick={event=>{const panel=event.currentTarget.closest('details');if(panel){panel.open=false;panel.querySelector('summary')?.focus()}}}>เสร็จแล้ว</button>
            </div>
          </details>
        </div>
        <div className="coverage-selected-panel"><h3>ครูที่ไม่อยู่ {draft.absentIds.length} คน</h3><div className="coverage-selected" aria-live="polite">{draft.absentIds.map(id=><button key={id} type="button" disabled={disabled} onClick={()=>change({absentIds:draft.absentIds.filter(i=>i!==id)})} aria-label={`นำ ${names[id]||id} ออกจากครูที่ไม่อยู่`}>{names[id]||id}<FiX aria-hidden="true"/></button>)}</div>{!draft.absentIds.length&&<p>รายชื่อครูที่เลือกจะแสดงตรงนี้</p>}</div>
      </div>
      <div className="coverage-band-row"><label>2. จัดครูดูแลประจำชั้น<select aria-label="เลือกช่วงชั้นดูแลประจำชั้น" value={draft.band} disabled={disabled||!!original} onChange={e=>{if(draft.rows.length&&!window.confirm('เปลี่ยนช่วงชั้นจะล้างครูที่เลือกในร่างนี้ ต้องการเปลี่ยนหรือไม่?'))return;change({band:e.target.value as CoverageBand,rows:[]})}}>{COVERAGE_BANDS.filter(b=>b.id===draft.band||rooms.some(r=>coverageBand(r.label)===b.id)).map(b=><option key={b.id} value={b.id}>{b.label}</option>)}</select></label><p>เลือกช่วงชั้นเพื่อแสดงห้อง แล้วเลือกครูดูแลแต่ละห้องด้านล่าง</p></div>
      <h3>ครูดูแลประจำชั้น ({draft.rows.length}/{shownRooms.length} ห้อง)</h3>
      <p>แนะนำครูในช่วงชั้นก่อน และเลือกครูจากช่วงชั้นอื่นได้ · ครูติดสอนยังเลือกได้ โปรดตรวจภารกิจที่แสดง</p>
      {availabilityNote&&<p role="status" className="sub-desk-warning">{availabilityNote}</p>}
      <div className="coverage-room-list"><div className="coverage-room-heading" aria-hidden="true"><span>ชั้น / ห้อง</span><span>ครูเข้าดูแลประจำชั้น</span></div>{shownRooms.map(room=>{const row=draft.rows.find(r=>r.roomId===room.id),details=row?warnings(row.teacherId,room.id):[],old=original?.rows.find(r=>r.roomId===room.id);return <div className="coverage-room" key={room.id}><label htmlFor={`coverage-${room.id}`}>{room.label}<small>ดูแลทั้งวัน</small></label><div><select id={`coverage-${room.id}`} value={row?.teacherId||''} disabled={disabled} onChange={e=>selectTeacher(room.id,e.target.value)}><option value="">เลือกครูดูแลประจำชั้น</option>{old&&row?.teacherId===old.teacherId&&!options.some(t=>t.id===old.teacherId)&&<option value={old.teacherId}>{old.teacherName} · จากเอกสารเดิม</option>}{[true,false].map(group=><optgroup key={String(group)} label={group?'ครูในช่วงชั้น':'ครูช่วงชั้นอื่น / ยังไม่ระบุช่วงชั้น'}>{options.filter(t=>recommended(t)===group).map(t=><option key={t.id} value={t.id}>{teacherName(t)}{availabilityKey!==dayKey?' · กำลังตรวจ':availabilityNote?' · ตรวจเวลาว่างไม่ได้':warnings(t.id,room.id).length?' · มีภารกิจตามตาราง':' · ไม่พบภารกิจตามตาราง'}</option>)}</optgroup>)}</select>{!!details.length&&<details className="coverage-conflicts"><summary>มีภารกิจ {details.length} รายการ · ยังเลือกได้</summary><ul>{details.map((detail,i)=><li key={i}>{detail}</li>)}</ul></details>}</div></div>})}</div>
      {!shownRooms.length&&<p>ยังไม่มีห้องในช่วงชั้นนี้ กรุณากำหนดชั้นเรียนก่อน</p>}
      <label>หมายเหตุท้ายเอกสาร<textarea aria-label="หมายเหตุท้ายเอกสาร" rows={3} maxLength={2000} disabled={disabled} value={draft.note||''} onChange={e=>change({note:e.target.value})} placeholder="เช่น คาบคอมพิวเตอร์และคาบว่ายน้ำสอนตามปกติ" style={{width:'100%'}}/></label>
      <footer className="coverage-actions"><button type="button" disabled={disabled} onClick={()=>{if(!dirty||window.confirm('ยกเลิกการแก้ไขที่ยังไม่บันทึก?')){setEditing(false);setDirty(false)}}}>ยกเลิก</button><button type="button" className="sub-roster-primary" disabled={disabled||!draft.date||!draft.rows.length||availabilityKey!==dayKey} onClick={()=>void save()}><FiSave/>บันทึกการจัดครู</button></footer>
    </section>}
    <section id="coverage-saved-history" className="sub-roster-saved"><div className="sub-roster-section-head"><h2>รายการดูแลประจำชั้นที่บันทึกแล้ว</h2><button type="button" disabled={disabled||dirty} onClick={()=>void reload()}>โหลดรายการล่าสุด</button></div>
      {!loading&&!documents.length&&<div className="sub-roster-empty"><FiUsers/><p>ยังไม่มีรายการในภาคเรียนนี้</p></div>}
      <label className="coverage-history-sort">เรียงตาม<select aria-label="เรียงรายการดูแลประจำชั้น" value={historySort} onChange={e=>{setHistorySort(e.target.value);setHistoryPage(1)}}><option value="newest">วันที่ใหม่สุดก่อน</option><option value="oldest">วันที่เก่าสุดก่อน</option></select></label>
      <div className="coverage-history">{historyPagination.items.map(record=><article key={record.id}><div><strong>{dateLabel(record.date)} · {COVERAGE_BANDS.find(b=>b.id===record.band)?.label}</strong><p>ครูไม่อยู่ {record.absent.length} คน · ดูแล {record.rows.length} ห้อง</p><details><summary>ดูรายชื่อและห้อง</summary><p>ครูที่ไม่อยู่: {record.absent.map(t=>t.name).join(', ')}</p><ul>{record.rows.map(r=><li key={r.roomId}>{r.roomLabel} — {r.teacherName}</li>)}</ul></details></div><div className="sub-history-actions"><button type="button" disabled={disabled} onClick={()=>void pdf(record)}><FiDownload/>PDF</button><button type="button" disabled={disabled||dirty} onClick={()=>begin(record)}><FiEdit2/>แก้ไข</button><button type="button" className="sub-roster-danger" disabled={disabled||dirty} onClick={()=>void remove(record)}><FiTrash2/>ลบ</button></div></article>)}</div>
      {!!historyPagination.total&&<SavedRecordPagination {...historyPagination} onPageSize={size=>{setHistoryPageSize(size);setHistoryPage(1)}} onPage={value=>{setHistoryPage(value);document.getElementById('coverage-saved-history')?.scrollIntoView({block:'start',behavior:'instant'})}} disabled={loading}/>}
    </section>
  </div>
}
