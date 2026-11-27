'use client'

import { useEffect, useMemo, useState } from 'react'
import { enqueueFileExport } from '@/lib/pdf/pdf-export-queue'
import { buildStudentNameListPdfBlob } from '@/lib/jspdf-name-list'
import { fetchNameListExportInit, fetchNameListStudents } from './actions'

type Year = { id: string; year_be: number; is_active: boolean }
type Classroom = {
  id: string
  level: string
  room: number
  academic_year_id: string
}

export default function NameListExportPage() {
  const [years, setYears] = useState<Year[]>([])
  const [classrooms, setClassrooms] = useState<Classroom[]>([])
  const [yearId, setYearId] = useState('')
  const [level, setLevel] = useState('')
  const [classroomId, setClassroomId] = useState('')
  const [loading, setLoading] = useState(true)
  const [queued, setQueued] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [withScores,setWithScores]=useState(false)
  const [scoreColumns,setScoreColumns]=useState(20)
  const [orientation,setOrientation]=useState<'portrait'|'landscape'>('portrait')
  const [semester,setSemester]=useState('')
  const [subjectName,setSubjectName]=useState('')
  const [lastLabel, setLastLabel] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    fetchNameListExportInit()
      .then(result => {
        if (!alive) return
        const nextYears = (result.years || []) as Year[]
        const nextClassrooms = (result.classrooms || []) as Classroom[]
        setYears(nextYears)
        setClassrooms(nextClassrooms)
        const active = nextYears.find(y => y.is_active) || nextYears[0]
        const requested=new URLSearchParams(window.location.search)
        const requestedRoom=nextClassrooms.find(c=>c.id===requested.get('classroom'))
        setYearId(requestedRoom?.academic_year_id||nextYears.find(y=>y.id===requested.get('year'))?.id||active?.id||'')
        if(requestedRoom){setLevel(requestedRoom.level);setClassroomId(requestedRoom.id)}
      })
      .catch((err: Error) => {
        if (alive) setError(err.message || 'โหลดข้อมูลไม่สำเร็จ')
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => { alive = false }
  }, [])

  const yearClassrooms = useMemo(
    () => classrooms.filter(c => c.academic_year_id === yearId),
    [classrooms, yearId],
  )
  const levels = useMemo(
    () => Array.from(new Set(yearClassrooms.map(c => c.level))).sort((a, b) => a.localeCompare(b, 'th')),
    [yearClassrooms],
  )
  const roomOptions = useMemo(
    () => yearClassrooms.filter(c => !level || c.level === level).sort((a, b) => a.room - b.room),
    [yearClassrooms, level],
  )
  const selectedClassroom = roomOptions.find(c => c.id === classroomId) || null

  useEffect(() => {
    if (!yearId) return
    if (level && !levels.includes(level)) setLevel(levels[0] || '')
    else if (!level && levels[0]) setLevel(levels[0])
  }, [yearId, levels, level])

  useEffect(() => {
    if (!classroomId) return
    if (!roomOptions.some(c => c.id === classroomId)) setClassroomId('')
  }, [roomOptions, classroomId])

  function handleExport() {
    if (!classroomId || !selectedClassroom) {
      setError('เลือกห้องเรียนก่อน')
      return
    }

    const roomId = classroomId
    const label = `รายชื่อ ${selectedClassroom.level}/${selectedClassroom.room}${withScores?' พร้อมตารางคะแนน':''}`
    const placeholderName = `รายชื่อ_${selectedClassroom.level}-${selectedClassroom.room}.pdf`

    setError(null)
    setQueued(true)
    setLastLabel(label)

    // สร้างด้วย jsPDF บนเครื่องผู้ใช้ แล้วใส่คิวมุมขวาล่าง (สลับหน้าได้)
    enqueueFileExport({
      fileName: placeholderName,
      label,
      run: async () => {
        const data = await fetchNameListStudents(roomId)
        if (!data.students.length) {
          throw new Error('ห้องนี้ยังไม่มีรายชื่อนักเรียน')
        }
        return buildStudentNameListPdfBlob({
          schoolName: data.schoolName,
          yearBe: data.yearBe,
          classroomLabel: data.classroomLabel,
          students: data.students,
          withScoreTable:withScores,scoreColumns,orientation,semester,subjectName,
        })
      },
    })

    window.setTimeout(() => setQueued(false), 400)
  }

  return (
    <div className="page-stack">
      <div className="hero-panel page-hero" style={{
        display: 'block',
        background: 'linear-gradient(135deg, #1E3A5F 0%, #3B6FA0 50%, #7DB3D9 100%)',
      }}>
        <p className="page-hero-kicker" style={{color:'rgba(255,255,255,.88)'}}>เอกสารนักเรียน</p>
        <h1 style={{margin:'0 0 6px',color:'#fff',fontSize:24}}>พิมพ์รายชื่อนักเรียน</h1>
        <p style={{margin:0,color:'rgba(255,255,255,.9)'}}>เลือกรายชื่ออย่างเดียว หรือเพิ่มช่องคะแนนว่างสำหรับบันทึกด้วยมือ</p>
      </div>

      <section className="card-padded">
        <div className="section-title" style={{ marginBottom: 4 }}>เลือกห้อง</div>
        <p style={{ margin: '0 0 16px', color: 'var(--text-3)', fontSize: 13 }}>
          กดส่งออกแล้วดูสถานะที่กล่องมุมขวาล่าง กดดาวน์โหลดเมื่อพร้อม
        </p>

        {loading ? (
          <p style={{ color: 'var(--text-3)', margin: 0 }}>กำลังโหลด...</p>
        ) : (
          <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
            <label style={{ display: 'grid', gap: 6 }}>
              <span className="form-label">ปีการศึกษา</span>
              <select
                className="form-input"
                value={yearId}
                onChange={e => { setYearId(e.target.value); setLevel(''); setClassroomId('') }}
              >
                {years.map(y => (
                  <option key={y.id} value={y.id}>
                    {y.year_be}{y.is_active ? ' (ปีปัจจุบัน)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 6 }}>
              <span className="form-label">ชั้น</span>
              <select
                className="form-input"
                value={level}
                onChange={e => { setLevel(e.target.value); setClassroomId('') }}
                disabled={!levels.length}
              >
                {!levels.length && <option value="">ไม่มีห้องเรียน</option>}
                {levels.map(l => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 6 }}>
              <span className="form-label">ห้อง</span>
              <select
                className="form-input"
                value={classroomId}
                onChange={e => setClassroomId(e.target.value)}
                disabled={!roomOptions.length}
              >
                <option value="">เลือกห้อง</option>
                {roomOptions.map(c => (
                  <option key={c.id} value={c.id}>{c.level}/{c.room}</option>
                ))}
              </select>
            </label>
          </div>
        )}

        <fieldset style={{margin:'22px 0 0',padding:16,border:'1px solid var(--border)',borderRadius:12}}>
          <legend className="form-label">รูปแบบเอกสาร</legend>
          <div style={{display:'flex',gap:20,flexWrap:'wrap'}}>
            <label style={{display:'flex',alignItems:'center',gap:8}}><input type="radio" name="name-list-format" checked={!withScores} onChange={()=>setWithScores(false)}/>รายชื่ออย่างเดียว</label>
            <label style={{display:'flex',alignItems:'center',gap:8}}><input type="radio" name="name-list-format" checked={withScores} onChange={()=>setWithScores(true)}/>รายชื่อพร้อมตารางคะแนนเปล่า</label>
          </div>
          <div style={{display:'grid',gap:14,gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',marginTop:16}}>
            <label style={{display:'grid',gap:6}}><span className="form-label">แนวกระดาษ</span><select className="form-input" value={orientation} onChange={e=>setOrientation(e.target.value as 'portrait'|'landscape')}><option value="portrait">A4 แนวตั้ง</option><option value="landscape">A4 แนวนอน</option></select></label>
            <label style={{display:'grid',gap:6}}><span className="form-label">ภาคเรียนบนเอกสาร</span><select className="form-input" value={semester} onChange={e=>setSemester(e.target.value)}><option value="">ทั้งปีการศึกษา / ไม่ระบุเทอม</option><option value="1">ภาคเรียนที่ 1</option><option value="2">ภาคเรียนที่ 2</option></select></label>
            {withScores&&<label style={{display:'grid',gap:6}}><span className="form-label">จำนวนช่องคะแนน</span><select className="form-input" value={scoreColumns} onChange={e=>setScoreColumns(Number(e.target.value))}>{[5,10,15,20,25].map(n=><option key={n} value={n}>{n} ช่อง</option>)}</select></label>}
          </div>
          {withScores&&<label style={{display:'grid',gap:6,marginTop:14}}><span className="form-label">รายวิชา (เว้นว่างเพื่อเขียนเอง)</span><input className="form-input" maxLength={150} value={subjectName} onChange={e=>setSubjectName(e.target.value)} placeholder="เช่น คณิตศาสตร์"/></label>}
          <p style={{margin:'12px 0 0',fontSize:13,color:'var(--text-3)'}}>{withScores?`พิมพ์รายชื่อพร้อมช่องว่าง ${scoreColumns} ช่องต่อคนสำหรับกรอกคะแนน หากต้องการช่องกว้างขึ้นให้เลือกแนวนอน`:'พิมพ์เลขที่ รหัสนักเรียน และชื่อ–นามสกุล โดยไม่มีช่องคะแนน'}</p>
        </fieldset>

        {error && (
          <div className="alert alert-error" style={{ marginTop: 16 }} role="alert">{error}</div>
        )}

        <div style={{ marginTop: 18, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading || queued || !classroomId}
            onClick={handleExport}
          >
            {queued ? 'ใส่คิวแล้ว...' : 'สร้าง PDF สำหรับพิมพ์'}
          </button>
          <span style={{ fontSize: 13, color: 'var(--text-3)' }}>
            เอกสาร A4 · ชื่อเต็ม · พร้อมพิมพ์
          </span>
        </div>

        {lastLabel && (
          <p style={{ margin: '14px 0 0', fontSize: 14 }}>
            คิวล่าสุด: <strong>{lastLabel}</strong> — ดูที่กล่องมุมขวาล่าง
          </p>
        )}
      </section>
    </div>
  )
}
