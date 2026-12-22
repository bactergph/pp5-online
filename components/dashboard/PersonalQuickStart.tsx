'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  claimMyPersonalSubjects,
  fetchPersonalQuickStart,
  savePersonalSchoolBasics,
  type PersonalQuickStartData,
} from '@/app/(shell)/dashboard/personal-setup-actions'
import { togglePersonalHomeroomRoom } from '@/app/(shell)/classroom-admin/personal-actions'
import { withSchoolPrefix } from '@/lib/school-path'

export default function PersonalQuickStart({ schoolCode }: { schoolCode: string | null }) {
  const router = useRouter()
  const [data, setData] = useState<PersonalQuickStartData | null>(null)
  const [loading, setLoading] = useState(true)
  const [activeStep, setActiveStep] = useState<1 | 2 | 3>(1)
  const [expanded, setExpanded] = useState(true)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null)

  const [schoolName, setSchoolName] = useState('')
  const [areaOffice, setAreaOffice] = useState('')
  const [directorName, setDirectorName] = useState('')
  const [academicHeadName, setAcademicHeadName] = useState('')

  const href = (path: string) => withSchoolPrefix(schoolCode, path)

  async function load(initial = false) {
    try {
      const res = await fetchPersonalQuickStart()
      setData(res)
      if (res) {
        setSchoolName(res.school.name)
        setAreaOffice(res.school.area_office)
        setDirectorName(res.school.director_name)
        setAcademicHeadName(res.school.academic_head_name)
        if (initial) {
          const allDone = res.steps.schoolDone && res.steps.roomsDone && res.steps.subjectsDone && res.claimableSubjectCount === 0
          setExpanded(!allDone)
          if (!res.steps.schoolDone) setActiveStep(1)
          else if (!res.steps.roomsDone) setActiveStep(2)
          else setActiveStep(3)
        }
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load(true) }, [])

  if (loading || !data) return null

  const doneCount = [data.steps.schoolDone, data.steps.roomsDone, data.steps.subjectsDone].filter(Boolean).length
  const allDone = doneCount === 3

  async function handleSaveSchool(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setFeedback(null)
    const res = await savePersonalSchoolBasics({
      name: schoolName,
      area_office: areaOffice,
      director_name: directorName,
      academic_head_name: academicHeadName,
    })
    setBusy(false)
    if (res.error) {
      setFeedback({ ok: false, text: res.error })
      return
    }
    setFeedback({ ok: true, text: 'บันทึกข้อมูลโรงเรียนและผู้ลงนามเรียบร้อย' })
    await load(false)
    setActiveStep(2)
    router.refresh()
  }

  async function handleToggleHomeroom(classroomId: string) {
    if (!data?.activeYear || busy) return
    setBusy(true)
    setFeedback(null)
    const res = await togglePersonalHomeroomRoom(data.activeYear.id, classroomId)
    setBusy(false)
    if (res.error) {
      setFeedback({ ok: false, text: res.error })
      return
    }
    setFeedback({ ok: true, text: 'อัปเดตห้องประจำชั้นของฉันแล้ว' })
    await load(false)
    window.dispatchEvent(new Event('personal-homeroom-changed'))
  }

  async function handleClaimSubjects() {
    if (!data?.activeYear || busy) return
    setBusy(true)
    setFeedback(null)
    const res = await claimMyPersonalSubjects(data.activeYear.id)
    setBusy(false)
    if (res.error) {
      setFeedback({ ok: false, text: res.error })
      return
    }
    setFeedback({ ok: true, text: `ผูกผู้สอนเป็นบัญชีหลักเรียบร้อย ${res.claimed} วิชา — พร้อมตั้งสัดส่วนและบันทึกคะแนนแล้ว` })
    await load(false)
    router.refresh()
  }

  return (
    <section
      className="control-card"
      aria-label="ตัวช่วยเริ่มใช้งานแพ็กเกจส่วนตัว"
      style={{ borderColor: allDone ? '#BBF7D0' : '#FCD34D', background: allDone ? '#F0FDF4' : '#FFFBEB' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ padding: '2px 10px', borderRadius: 999, fontSize: 12, fontWeight: 700, background: '#1E293B', color: '#FFFFFF' }}>
              {data.planLabel}
            </span>
            <span style={{ padding: '2px 10px', borderRadius: 999, fontSize: 12, fontWeight: 700, background: '#FFFFFF', color: '#334155', border: '1px solid #CBD5E1' }}>
              ห้องสอน {data.usedRoomCount} / {data.roomLimit} ห้อง
            </span>
            <span style={{ padding: '2px 10px', borderRadius: 999, fontSize: 12, fontWeight: 700, background: '#FFFFFF', color: '#047857', border: '1px solid #A7F3D0' }}>
              ประจำชั้น {data.selectedHomeroomIds.length} / {data.homeroomLimit} ห้อง
            </span>
          </div>
          <div style={{ fontWeight: 700, fontSize: 15, color: '#0F172A' }}>
            {allDone
              ? 'พร้อมใช้งานครบ 3 ขั้นแล้ว — เริ่มบันทึกคะแนนและงานประจำชั้นได้ทันที'
              : `เริ่มใช้งานโหมดครูส่วนตัวใน 3 ขั้น (${doneCount}/3 ขั้น)`}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          style={{ fontSize: 13 }}
          onClick={() => setExpanded(v => !v)}
        >
          {expanded ? 'ซ่อนตัวช่วย' : 'เปิดตัวช่วย 3 ขั้น'}
        </button>
      </div>

      {expanded && (
        <div style={{ marginTop: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, marginBottom: 14 }}>
            {([
              { id: 1 as const, label: '1. โรงเรียนและผู้ลงนาม', done: data.steps.schoolDone },
              { id: 2 as const, label: '2. ห้องที่สอน & ประจำชั้น', done: data.steps.roomsDone },
              { id: 3 as const, label: '3. วิชาที่สอน & คะแนน', done: data.steps.subjectsDone },
            ]).map(step => (
              <button
                key={step.id}
                type="button"
                onClick={() => { setActiveStep(step.id); setFeedback(null) }}
                style={{
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: 10,
                  cursor: 'pointer',
                  border: activeStep === step.id ? '2px solid #0F766E' : '1px solid #CBD5E1',
                  background: activeStep === step.id ? '#FFFFFF' : 'rgba(255,255,255,0.65)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  fontSize: 13,
                  fontWeight: 700,
                  color: '#0F172A',
                }}
              >
                <span>{step.label}</span>
                <span style={{ fontSize: 12, color: step.done ? '#059669' : '#B45309' }}>
                  {step.done ? '✓ เสร็จ' : 'รอทำ'}
                </span>
              </button>
            ))}
          </div>

          {feedback && (
            <div
              role={feedback.ok ? 'status' : 'alert'}
              style={{
                marginBottom: 12,
                padding: '9px 12px',
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 600,
                background: feedback.ok ? '#DCFCE7' : '#FEE2E2',
                color: feedback.ok ? '#166534' : '#991B1B',
              }}
            >
              {feedback.text}
            </div>
          )}

          {activeStep === 1 && (
            <form onSubmit={handleSaveSchool} style={{ background: '#FFFFFF', borderRadius: 12, padding: 16, border: '1px solid #E2E8F0' }}>
              <p style={{ margin: '0 0 12px', fontSize: 13, color: '#475569' }}>
                กรอกข้อมูลพื้นฐานสำหรับหัวกระดาษและช่องลงนามใน ปพ.5 / ปพ.6 (ไม่ต้องตั้งลิงก์โรงเรียนสำหรับครูหลายคน)
              </p>
              <div className="form-grid" style={{ gap: 12 }}>
                <div>
                  <label className="form-label">ชื่อโรงเรียน *</label>
                  <input className="form-input" value={schoolName} onChange={e => setSchoolName(e.target.value)} required placeholder="เช่น โรงเรียนบ้าน..." />
                </div>
                <div>
                  <label className="form-label">สำนักงานเขตพื้นที่ / สังกัด</label>
                  <input className="form-input" value={areaOffice} onChange={e => setAreaOffice(e.target.value)} placeholder="เช่น สพป. ..." />
                </div>
                <div>
                  <label className="form-label">ชื่อผู้อำนวยการ (สำหรับลงนาม)</label>
                  <input className="form-input" value={directorName} onChange={e => setDirectorName(e.target.value)} placeholder="นาย/นาง/นางสาว ..." />
                </div>
                <div>
                  <label className="form-label">ชื่อหัวหน้าวิชาการ (สำหรับลงนาม)</label>
                  <input className="form-input" value={academicHeadName} onChange={e => setAcademicHeadName(e.target.value)} placeholder="นาย/นาง/นางสาว ..." />
                </div>
              </div>
              <div style={{ marginTop: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <a href={href('/settings/school')} style={{ fontSize: 13, color: '#0F766E', fontWeight: 600 }}>ตั้งค่าโลโก้ / รายละเอียดเพิ่มเติม →</a>
                <button type="submit" disabled={busy} className="btn btn-primary" style={{ fontSize: 13 }}>
                  {busy ? 'กำลังบันทึก...' : 'บันทึกขั้นที่ 1 และไปขั้นถัดไป'}
                </button>
              </div>
            </form>
          )}

          {activeStep === 2 && (
            <div style={{ background: '#FFFFFF', borderRadius: 12, padding: 16, border: '1px solid #E2E8F0' }}>
              <p style={{ margin: '0 0 12px', fontSize: 13, color: '#475569' }}>
                ปีการศึกษา {data.activeYear?.year_be || '—'} · มีห้องเรียน {data.rooms.length} ห้อง · นักเรียน {data.studentCount.toLocaleString('th-TH')} คน · กดเลือกห้องด้านล่างเพื่อตั้งเป็น <b>ห้องประจำชั้นของฉัน</b> (สูงสุด {data.homeroomLimit} ห้อง)
              </p>
              {data.rooms.length > 0 ? (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                  {data.rooms.map(room => {
                    const selected = data.selectedHomeroomIds.includes(room.id)
                    return (
                      <button
                        key={room.id}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleHomeroom(room.id)}
                        style={{
                          padding: '7px 12px',
                          borderRadius: 999,
                          fontSize: 13,
                          fontWeight: 700,
                          cursor: busy ? 'wait' : 'pointer',
                          border: selected ? '2px solid #059669' : '1px solid #CBD5E1',
                          background: selected ? '#ECFDF5' : '#F8FAFC',
                          color: selected ? '#047857' : '#334155',
                        }}
                      >
                        {selected ? `★ ${room.level}/${room.room} (ประจำชั้น)` : `${room.level}/${room.room}`}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <p style={{ margin: '0 0 12px', fontSize: 13, color: '#B45309', fontWeight: 600 }}>
                  ยังไม่มีห้องเรียน — กด “ตั้งค่าชั้นเรียน” เพื่อสร้างห้องที่สอนก่อนครับ
                </p>
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <a href={href('/classrooms')} className="btn btn-primary" style={{ fontSize: 13 }}>ตั้งค่า / เพิ่มห้องเรียน</a>
                  <a href={href('/students')} className="btn btn-secondary" style={{ fontSize: 13 }}>จัดการ / นำเข้านักเรียน (DMC)</a>
                </div>
                <button type="button" className="btn btn-ghost" style={{ fontSize: 13 }} onClick={() => setActiveStep(3)}>
                  ไปขั้นที่ 3 →
                </button>
              </div>
            </div>
          )}

          {activeStep === 3 && (
            <div style={{ background: '#FFFFFF', borderRadius: 12, padding: 16, border: '1px solid #E2E8F0' }}>
              <p style={{ margin: '0 0 10px', fontSize: 13, color: '#475569' }}>
                โหมดสมาชิกส่วนตัวสามารถตั้งสัดส่วนและบันทึกคะแนนได้ทุกวิชาในห้องของคุณทันที · ตอนนี้มี <b>{data.totalSubjectCount} รายวิชา</b> ในปีการศึกษาปัจจุบัน
              </p>
              {data.claimableSubjectCount > 0 && (
                <div style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 10, background: '#F0FDF4', border: '1px solid #86EFAC', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 13, color: '#166534', fontWeight: 600 }}>
                    มี {data.claimableSubjectCount} วิชาที่ยังไม่ได้ระบุชื่อบัญชีหลักของคุณเป็นชื่อครูผู้สอนบนเอกสาร ปพ.5
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleClaimSubjects()}
                    className="btn btn-secondary"
                    style={{ fontSize: 13 }}
                  >
                    {busy ? 'กำลังอัปเดต...' : `ใส่ชื่อฉันในเอกสาร ปพ.5 (${data.claimableSubjectCount} วิชา)`}
                  </button>
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <a href={href('/settings/subjects')} className="btn btn-primary" style={{ fontSize: 13 }}>เพิ่มวิชาเข้าห้องเรียน</a>
                <a href={href('/score-config')} className="btn btn-secondary" style={{ fontSize: 13 }}>กำหนดสัดส่วนคะแนน</a>
                <a href={href('/scores')} className="btn btn-secondary" style={{ fontSize: 13 }}>เริ่มบันทึกคะแนน</a>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
