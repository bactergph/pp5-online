'use client'

import {useEffect,useRef,useState} from 'react'
import {fetchClassroomInit,fetchClassroomTeachers,fetchClassrooms,saveClassroom} from '@/app/classrooms/actions'
import TeacherOptions from '@/components/teachers/TeacherOptions'
import PersonalHomeroomPanel from '@/components/classroom-admin/PersonalHomeroomPanel'
import {COVERAGE_BANDS,coverageBand,type CoverageBand} from '@/lib/classroom-coverage'
import './homeroom-assignments.css'

type Teacher={id:string;prefix:string;full_name:string;homeroomLevel?:string|null}
type Room={id:string;level:string;room:number;academic_year_id:string;student_count:number;homeroom_teacher_id:string|null;homeroom_teacher2_id:string|null}
type Assignment={first:string;second:string}
const assignment=(room:Room):Assignment=>({first:room.homeroom_teacher_id||'',second:room.homeroom_teacher2_id||''})
export default function HomeroomAssignments({onCoverage}:{onCoverage:()=>void}){
  const [years,setYears]=useState<{id:string;year_be:number;is_active:boolean}[]>([]),[year,setYear]=useState('')
  const [rooms,setRooms]=useState<Room[]>([]),[teachers,setTeachers]=useState<Teacher[]>([]),[canManage,setCanManage]=useState(false)
  const [band,setBand]=useState<CoverageBand>('primary-lower'),[loading,setLoading]=useState(true),[saving,setSaving]=useState(''),[refreshing,setRefreshing]=useState(false)
  const [drafts,setDrafts]=useState<Record<string,Assignment>>({}),[error,setError]=useState(''),[notice,setNotice]=useState('')
  const request=useRef(0),operation=useRef(false)
  const dirtyIds=rooms.filter(room=>{const d=drafts[room.id];return d&&(d.first!==(room.homeroom_teacher_id||'')||d.second!==(room.homeroom_teacher2_id||''))}).map(r=>r.id)
  const disabled=loading||!!saving||refreshing
  function setRoomData(rows:Room[]){setRooms(rows);setDrafts({});setBand(current=>rows.some(r=>coverageBand(r.level)===current)?current:COVERAGE_BANDS.find(b=>rows.some(r=>coverageBand(r.level)===b.id))?.id||'primary-lower')}
  useEffect(()=>{let active=true;void fetchClassroomInit().then(data=>{if(!active)return;setYears(data.years);setYear(data.activeYearId||'');setTeachers(data.teachers);setCanManage(data.canManage);setRoomData(data.classrooms||[])}).catch(()=>{if(active)setError('โหลดข้อมูลครูประจำชั้นไม่สำเร็จ กรุณาโหลดหน้าใหม่')}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[])
  useEffect(()=>{const guard=(event:BeforeUnloadEvent)=>{if(dirtyIds.length){event.preventDefault();event.returnValue=''}};window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard)},[dirtyIds.length])
  function discard(){return !dirtyIds.length||window.confirm('มีครูประจำชั้นที่ยังไม่บันทึก ต้องการออกโดยไม่บันทึกหรือไม่?')}
  async function changeYear(value:string){if(disabled||!discard())return;const ticket=++request.current;setLoading(true);setError('');setNotice('');try{const rows=await fetchClassrooms(value);if(ticket!==request.current)return;setYear(value);setRoomData(rows)}catch{setError('โหลดห้องเรียนไม่สำเร็จ กรุณาลองใหม่')}finally{if(ticket===request.current)setLoading(false)}}
  async function refreshTeachers(){if(disabled)return;setRefreshing(true);setError('');try{setTeachers(await fetchClassroomTeachers());setNotice('อัปเดตรายชื่อบุคลากรแล้ว')}catch{setError('อัปเดตรายชื่อครูไม่สำเร็จ กรุณาลองใหม่')}finally{setRefreshing(false)}}
  async function save(room:Room){
    if(disabled||operation.current||!canManage)return
    const d=drafts[room.id]||assignment(room)
    if(d.first&&d.first===d.second){setError(`ห้อง ${room.level}/${room.room}: ครูทั้งสองคนต้องไม่ซ้ำกัน`);return}
    operation.current=true;setSaving(room.id);setError('');setNotice('')
    try{const result=await saveClassroom(room.id,{level:room.level,room:room.room,academic_year_id:year,homeroom_teacher_id:d.first||null,homeroom_teacher2_id:d.second||null});if(result.error)throw Error(result.error)
      setRooms(current=>current.map(r=>r.id===room.id?{...r,homeroom_teacher_id:d.first||null,homeroom_teacher2_id:d.second||null}:r));setDrafts(current=>{const next={...current};delete next[room.id];return next});setNotice(`บันทึกครูประจำชั้น ${room.level}/${room.room} แล้ว`)
    }catch(e){setError(e instanceof Error?e.message:'บันทึกไม่สำเร็จ กรุณาลองใหม่')}finally{operation.current=false;setSaving('')}
  }
  const bands=COVERAGE_BANDS.filter(b=>rooms.some(r=>coverageBand(r.level)===b.id))
  const visible=rooms.filter(r=>coverageBand(r.level)===band).sort((a,b)=>a.level.localeCompare(b.level,'th',{numeric:true})||a.room-b.room)
  const teacherName=(id:string)=>{const t=teachers.find(t=>t.id===id);return t?`${t.prefix||''}${t.full_name}`:'ครูที่บันทึกไว้เดิม'}
  return <div className="page-stack homeroom-assignments">
    <PersonalHomeroomPanel/>
    <header className="page-hero"><div><span className="page-hero-kicker">การจัดการชั้นเรียน</span><h1 className="page-title">กำหนดครูประจำชั้น</h1><p className="page-subtitle">เลือกช่วงชั้น แล้วเลือกครูให้แต่ละห้องจากรายการด้านล่าง</p></div>{canManage&&<button type="button" className="btn btn-secondary" disabled={disabled} onClick={()=>{if(discard())onCoverage()}}>จัดครูดูแลแทนรายวัน</button>}</header>
    <p className="homeroom-purpose">หน้านี้กำหนดครูประจำชั้นของปีการศึกษา · หากครูไม่อยู่และต้องการจัดคนดูแลทั้งวัน ให้เลือก “จัดครูดูแลแทนรายวัน”</p>
    {error&&<p role="alert" className="alert alert-error">{error}</p>}{notice&&<p role="status" className="alert alert-success">{notice}</p>}
    <section className="control-card homeroom-controls"><label className="homeroom-field">ปีการศึกษา<select aria-label="ปีการศึกษา" className="form-input" disabled={disabled} value={year} onChange={e=>void changeYear(e.target.value)}>{years.map(y=><option key={y.id} value={y.id}>{y.year_be}{y.is_active?' (ปัจจุบัน)':''}</option>)}</select></label><label className="homeroom-field">ช่วงชั้น<select aria-label="ช่วงชั้น" className="form-input" disabled={disabled||!bands.length} value={band} onChange={e=>setBand(e.target.value as CoverageBand)}>{bands.map(b=><option key={b.id} value={b.id}>{b.label}</option>)}</select></label><div className="homeroom-teachers"><span>บุคลากรที่เลือกได้ {teachers.length} คน</span><button type="button" className="btn btn-secondary" disabled={disabled} onClick={()=>void refreshTeachers()}>{refreshing?'กำลังอัปเดต…':'อัปเดตรายชื่อครู'}</button></div></section>
    {loading?<p role="status">กำลังโหลดห้องเรียน…</p>:<section className="card-padded"><div className="homeroom-list-title"><h2 className="section-title">{COVERAGE_BANDS.find(b=>b.id===band)?.label} · {visible.length} ห้อง</h2><span role="status">{dirtyIds.length?`ยังไม่บันทึก ${dirtyIds.length} ห้อง`:'ข้อมูลที่บันทึกแล้ว'}</span></div>
      {!!dirtyIds.length&&<p className="homeroom-hint">กดบันทึกที่แถวห้องหลังเปลี่ยนครู · เปลี่ยนช่วงชั้นแล้วข้อมูลที่ยังไม่บันทึกยังอยู่</p>}
      <div className="homeroom-rows"><div className="homeroom-row homeroom-row-head" aria-hidden="true"><span>ชั้น / ห้อง</span><span>ครูประจำชั้น</span><span>ครูประจำชั้นคนที่ 2</span><span>สถานะ / บันทึก</span></div>{visible.map(room=>{const d=drafts[room.id]||assignment(room),dirty=dirtyIds.includes(room.id);const choices=(field:'first'|'second')=><><option value="">ไม่ระบุ</option>{d[field]&&!teachers.some(t=>t.id===d[field])&&<option value={d[field]}>{teacherName(d[field])}</option>}<TeacherOptions teachers={teachers}/></>;return <div className="homeroom-row" key={room.id}><div className="homeroom-room"><strong>{room.level}/{room.room}</strong><small>นักเรียน {room.student_count} คน</small></div><label><span className="homeroom-mobile-label">ครูประจำชั้น</span><select aria-label={`ครูประจำชั้น ${room.level}/${room.room}`} disabled={disabled||!canManage} className="form-input" value={d.first} onChange={e=>setDrafts(current=>({...current,[room.id]:{...d,first:e.target.value}}))}>{choices('first')}</select></label><label><span className="homeroom-mobile-label">ครูประจำชั้นคนที่ 2</span><select aria-label={`ครูประจำชั้นคนที่ 2 ${room.level}/${room.room}`} disabled={disabled||!canManage} className="form-input" value={d.second} onChange={e=>setDrafts(current=>({...current,[room.id]:{...d,second:e.target.value}}))}>{choices('second')}</select></label><div className="homeroom-row-actions"><span>{saving===room.id?'กำลังบันทึก…':dirty?'ยังไม่บันทึก':'บันทึกแล้ว'}</span>{canManage&&<button type="button" className="btn btn-primary" disabled={disabled||!dirty} onClick={()=>void save(room)}>บันทึก</button>}</div></div>})}</div>
      {!visible.length&&<p className="homeroom-hint">ยังไม่มีห้องเรียนในปีนี้ กรุณาตั้งค่าชั้นเรียนก่อน</p>}
    </section>}
  </div>
}
