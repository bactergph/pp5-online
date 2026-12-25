'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import AppAlertModal from '@/components/AppAlertModal'
import LoadingButton from '@/components/LoadingButton'
import './kindergarten.css'
import {
  fetchKindergartenClassrooms,
  fetchKindergartenEvaluationData,
  fetchKindergartenInit,
  saveKindergartenEvaluations,
  type KindergartenClassroomOption,
  type KindergartenYearOption,
} from '@/app/(shell)/kindergarten/actions'
import {
  KINDERGARTEN_DOMAINS,
  KINDERGARTEN_LEVEL_OPTIONS,
  KINDERGARTEN_STANDARD_KEYS,
  KINDERGARTEN_STANDARDS,
  summarizeKindergartenStudent,
  type KindergartenDomainId,
  type KindergartenLevelScore,
} from '@/lib/kindergarten'
import type { KindergartenReportStudent } from '@/lib/kindergarten-report'

type DomainTab = 'all' | KindergartenDomainId | 'notes'

type StudentDraft = {
  scores: Record<string, KindergartenLevelScore | null>
  weight_kg: string
  height_cm: string
  days_present: string
  days_total: string
  teacher_note: string
}

function emptyDraft(): StudentDraft {
  const scores: Record<string, KindergartenLevelScore | null> = {}
  for (const key of KINDERGARTEN_STANDARD_KEYS) scores[key] = null
  return {
    scores,
    weight_kg: '',
    height_cm: '',
    days_present: '',
    days_total: '',
    teacher_note: '',
  }
}

export default function KindergartenEvaluationEntry() {
  const [years, setYears] = useState<KindergartenYearOption[]>([])
  const [yearId, setYearId] = useState('')
  const [classrooms, setClassrooms] = useState<KindergartenClassroomOption[]>([])
  const [classroomId, setClassroomId] = useState('')
  const [term, setTerm] = useState<1 | 2>(1)
  const [canEdit, setCanEdit] = useState(true)
  const [activeDomain, setActiveDomain] = useState<DomainTab>('all')

  const [students, setStudents] = useState<KindergartenReportStudent[]>([])
  const [drafts, setDrafts] = useState<Record<string, StudentDraft>>({})
  const [migrationMissing, setMigrationMissing] = useState(false)
  const [loadingInit, setLoadingInit] = useState(true)
  const [loadingData, setLoadingData] = useState(false)
  const [saving, setSaving] = useState(false)

  const [alert, setAlert] = useState<{
    open: boolean
    type: 'success' | 'error' | 'confirm'
    title: string
    message: string
  }>({ open: false, type: 'success', title: '', message: '' })

  const loadRoomData = useCallback(async (nextRoomId: string, nextYearId: string, nextTerm: 1 | 2) => {
    if (!nextRoomId || !nextYearId) {
      setStudents([])
      setDrafts({})
      return
    }
    setLoadingData(true)
    try {
      const res = await fetchKindergartenEvaluationData(nextRoomId, nextYearId, nextTerm)
      setMigrationMissing(res.migrationMissing)
      setStudents(res.students)
      const recMap = new Map(res.records.map(r => [r.student_id, r]))
      const nextDrafts: Record<string, StudentDraft> = {}
      for (const s of res.students) {
        const rec = recMap.get(s.id)
        if (rec) {
          nextDrafts[s.id] = {
            scores: { ...rec.scores },
            weight_kg: rec.weight_kg !== null ? String(rec.weight_kg) : '',
            height_cm: rec.height_cm !== null ? String(rec.height_cm) : '',
            days_present: rec.days_present !== null ? String(rec.days_present) : '',
            days_total: rec.days_total !== null ? String(rec.days_total) : '',
            teacher_note: rec.teacher_note || '',
          }
        } else {
          nextDrafts[s.id] = emptyDraft()
        }
      }
      setDrafts(nextDrafts)
    } catch (err) {
      setAlert({
        open: true,
        type: 'error',
        title: 'โหลดข้อมูลไม่สำเร็จ',
        message: err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการโหลดข้อมูลพัฒนาการอนุบาล',
      })
    } finally {
      setLoadingData(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void fetchKindergartenInit()
      .then(async init => {
        if (!active) return
        setCanEdit(init.canEdit)
        setYears(init.years)
        setYearId(init.activeYearId)
        setClassrooms(init.classrooms)
        const firstRoom = init.classrooms[0]?.id || ''
        setClassroomId(firstRoom)
        setLoadingInit(false)
        if (firstRoom && init.activeYearId) {
          await loadRoomData(firstRoom, init.activeYearId, 1)
        }
      })
      .catch(err => {
        if (!active) return
        setLoadingInit(false)
        setAlert({
          open: true,
          type: 'error',
          title: 'โหลดข้อมูลตั้งต้นไม่สำเร็จ',
          message: err instanceof Error ? err.message : 'ไม่สามารถโหลดปีการศึกษาและห้องเรียนอนุบาลได้',
        })
      })
    return () => {
      active = false
    }
  }, [loadRoomData])

  async function handleYearChange(nextYearId: string) {
    setYearId(nextYearId)
    setLoadingData(true)
    try {
      const rooms = await fetchKindergartenClassrooms(nextYearId)
      setClassrooms(rooms)
      const firstRoom = rooms[0]?.id || ''
      setClassroomId(firstRoom)
      if (firstRoom) {
        await loadRoomData(firstRoom, nextYearId, term)
      } else {
        setStudents([])
        setDrafts({})
        setLoadingData(false)
      }
    } catch (err) {
      setLoadingData(false)
      setAlert({
        open: true,
        type: 'error',
        title: 'โหลดห้องเรียนไม่สำเร็จ',
        message: err instanceof Error ? err.message : 'โหลดห้องเรียนอนุบาลไม่สำเร็จ',
      })
    }
  }

  async function handleClassroomChange(nextRoomId: string) {
    setClassroomId(nextRoomId)
    await loadRoomData(nextRoomId, yearId, term)
  }

  async function handleTermChange(nextTerm: 1 | 2) {
    setTerm(nextTerm)
    await loadRoomData(classroomId, yearId, nextTerm)
  }

  const visibleStandards = useMemo(() => {
    if (activeDomain === 'all') return KINDERGARTEN_STANDARDS
    if (activeDomain === 'notes') return []
    return KINDERGARTEN_STANDARDS.filter(s => s.domain === activeDomain)
  }, [activeDomain])

  const completionStats = useMemo(() => {
    let complete = 0
    for (const s of students) {
      const draft = drafts[s.id]
      if (draft && summarizeKindergartenStudent(draft.scores).isComplete) complete += 1
    }
    return { complete, total: students.length }
  }, [students, drafts])

  function setStudentScore(studentId: string, stdKey: string, value: string) {
    const parsed = value === '3' ? 3 : value === '2' ? 2 : value === '1' ? 1 : null
    setDrafts(prev => {
      const current = prev[studentId] || emptyDraft()
      return {
        ...prev,
        [studentId]: {
          ...current,
          scores: { ...current.scores, [stdKey]: parsed },
        },
      }
    })
  }

  function setStudentField(studentId: string, field: keyof Omit<StudentDraft, 'scores'>, value: string) {
    setDrafts(prev => {
      const current = prev[studentId] || emptyDraft()
      return {
        ...prev,
        [studentId]: { ...current, [field]: value },
      }
    })
  }

  function fillStandardForAll(stdKey: string, score: KindergartenLevelScore) {
    setDrafts(prev => {
      const next = { ...prev }
      for (const s of students) {
        const current = next[s.id] || emptyDraft()
        next[s.id] = {
          ...current,
          scores: { ...current.scores, [stdKey]: score },
        }
      }
      return next
    })
  }

  function fillAllVisibleForClass(score: KindergartenLevelScore) {
    const keys = visibleStandards.map(s => s.key)
    if (!keys.length) return
    setDrafts(prev => {
      const next = { ...prev }
      for (const s of students) {
        const current = next[s.id] || emptyDraft()
        const scores = { ...current.scores }
        for (const k of keys) scores[k] = score
        next[s.id] = { ...current, scores }
      }
      return next
    })
  }

  async function handleSave() {
    if (!classroomId || !yearId) return
    setSaving(true)
    try {
      const rows = students.map(s => {
        const d = drafts[s.id] || emptyDraft()
        return {
          student_id: s.id,
          scores: d.scores,
          weight_kg: d.weight_kg.trim() === '' ? null : Number(d.weight_kg),
          height_cm: d.height_cm.trim() === '' ? null : Number(d.height_cm),
          days_present: d.days_present.trim() === '' ? null : Number(d.days_present),
          days_total: d.days_total.trim() === '' ? null : Number(d.days_total),
          teacher_note: d.teacher_note,
        }
      })
      const res = await saveKindergartenEvaluations({
        classroomId,
        academicYearId: yearId,
        term,
        rows,
      })
      setAlert({
        open: true,
        type: 'success',
        title: 'บันทึกผลประเมินพัฒนาการแล้ว',
        message: `บันทึกข้อมูลนักเรียนอนุบาล ${res.count} คน (ภาคเรียนที่ ${term}) เรียบร้อยแล้ว`,
      })
    } catch (err) {
      setAlert({
        open: true,
        type: 'error',
        title: 'บันทึกไม่สำเร็จ',
        message: err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการบันทึกข้อมูล',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page-stack">
      <div className="page-header">
        <div>
          <h1 className="page-title">ประเมินพัฒนาการปฐมวัย 4 ด้าน</h1>
          <p className="page-subtitle">
            หลักสูตรการศึกษาปฐมวัย พ.ศ. 2560 (12 มาตรฐาน) · ระดับคุณภาพ 3 = ดี · 2 = พอใช้ · 1 = ควรเสริม
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Link href="/kindergarten/report" className="btn btn-secondary">
            ไปหน้าพิมพ์สมุดรายงานอนุบาล (A4)
          </Link>
          {canEdit && students.length > 0 && !migrationMissing && (
            <LoadingButton loading={saving} className="btn btn-primary" onClick={handleSave}>
              บันทึกผลประเมิน
            </LoadingButton>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="control-card" style={{ padding: 16 }}>
        <div className="kg-filter-grid">
          <div>
            <label className="form-label" htmlFor="kg-year">ปีการศึกษา</label>
            <select
              id="kg-year"
              className="form-input"
              value={yearId}
              disabled={loadingInit}
              onChange={e => void handleYearChange(e.target.value)}
            >
              {years.map(y => (
                <option key={y.id} value={y.id}>
                  {y.year_be}{y.is_active ? ' (ปัจจุบัน)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="form-label" htmlFor="kg-room">ห้องเรียนอนุบาล</label>
            <select
              id="kg-room"
              className="form-input"
              value={classroomId}
              disabled={loadingInit || classrooms.length === 0}
              onChange={e => void handleClassroomChange(e.target.value)}
            >
              {classrooms.length === 0 ? (
                <option value="">ยังไม่มีห้องเรียน อ.1–อ.3</option>
              ) : (
                classrooms.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.level}/{r.room}
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className="form-label" htmlFor="kg-term">ภาคเรียน</label>
            <select
              id="kg-term"
              className="form-input"
              value={term}
              onChange={e => void handleTermChange(Number(e.target.value) === 2 ? 2 : 1)}
            >
              <option value={1}>ภาคเรียนที่ 1</option>
              <option value={2}>ภาคเรียนที่ 2</option>
            </select>
          </div>
          <div>
            <div className="form-label">ความคืบหน้า</div>
            <div style={{ minHeight: 44, display: 'flex', alignItems: 'center', fontWeight: 700, color: 'var(--ws-ink, #0a6257)' }}>
              ประเมินครบ 12 มฐ.: {completionStats.complete} / {completionStats.total} คน
            </div>
          </div>
        </div>
      </div>

      {migrationMissing && (
        <div className="data-card" style={{ padding: 24 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>ยังไม่ได้ติดตั้งตารางประเมินพัฒนาการอนุบาล</h2>
          <p style={{ margin: 0, color: '#475569' }}>
            กรุณารันไฟล์ SQL <code>supabase/migrations/122_kindergarten_evaluations.sql</code> ใน Supabase SQL Editor แล้วรีเฟรชหน้านี้
          </p>
        </div>
      )}

      {!loadingInit && classrooms.length === 0 && (
        <div className="data-card" style={{ padding: 28, textAlign: 'center' }}>
          <p style={{ margin: '0 0 12px', color: '#475569' }}>
            ยังไม่มีห้องเรียนระดับอนุบาล (อ.1–อ.3) ในปีการศึกษาที่เลือก
          </p>
          <Link href="/classrooms" className="btn btn-primary">
            ไปเพิ่มห้องเรียนอนุบาลที่เมนู &ldquo;ชั้นที่เปิดสอน&rdquo;
          </Link>
        </div>
      )}

      {!migrationMissing && classrooms.length > 0 && (
        <>
          {/* Domain Tabs */}
          <div className="kg-domain-tabs" role="tablist" aria-label="เลือกด้านพัฒนาการ">
            <button
              type="button"
              role="tab"
              aria-selected={activeDomain === 'all'}
              className={`kg-domain-tab ${activeDomain === 'all' ? 'is-active' : ''}`}
              onClick={() => setActiveDomain('all')}
            >
              ทุกด้าน (12 มาตรฐาน)
            </button>
            {KINDERGARTEN_DOMAINS.map(d => (
              <button
                key={d.id}
                type="button"
                role="tab"
                aria-selected={activeDomain === d.id}
                className={`kg-domain-tab ${activeDomain === d.id ? 'is-active' : ''}`}
                onClick={() => setActiveDomain(d.id)}
              >
                {d.shortLabel}
              </button>
            ))}
            <button
              type="button"
              role="tab"
              aria-selected={activeDomain === 'notes'}
              className={`kg-domain-tab ${activeDomain === 'notes' ? 'is-active' : ''}`}
              onClick={() => setActiveDomain('notes')}
            >
              น้ำหนัก/ส่วนสูง และบันทึกครู
            </button>
          </div>

          {/* Data Board */}
          <section className="data-card" style={{ padding: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
              <div style={{ fontSize: 14, color: '#475569' }}>
                นักเรียนอนุบาล <strong>{students.length}</strong> คน · ภาคเรียนที่ <strong>{term}</strong>
              </div>
              {canEdit && activeDomain !== 'notes' && students.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => fillAllVisibleForClass(3)}
                  >
                    เติม &ldquo;ดี (3)&rdquo; ทุกช่องที่แสดง
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => fillAllVisibleForClass(2)}
                  >
                    เติม &ldquo;พอใช้ (2)&rdquo; ทุกช่องที่แสดง
                  </button>
                </div>
              )}
            </div>

            {loadingData ? (
              <div style={{ padding: 36, textAlign: 'center', color: '#64748b' }}>กำลังโหลดข้อมูลนักเรียนอนุบาล...</div>
            ) : students.length === 0 ? (
              <div style={{ padding: 36, textAlign: 'center', color: '#64748b' }}>ยังไม่มีนักเรียนในห้องนี้</div>
            ) : activeDomain === 'notes' ? (
              <div style={{ overflowX: 'auto' }}>
                <table className="thai-table">
                  <thead>
                    <tr>
                      <th style={{ width: 52, textAlign: 'center' }}>เลขที่</th>
                      <th style={{ minWidth: 190 }}>ชื่อ - นามสกุล</th>
                      <th style={{ width: 100 }}>น้ำหนัก (กก.)</th>
                      <th style={{ width: 105 }}>ส่วนสูง (ซม.)</th>
                      <th style={{ width: 100 }}>มาเรียน (วัน)</th>
                      <th style={{ width: 105 }}>วันเรียนทั้งหมด</th>
                      <th style={{ minWidth: 260 }}>บันทึกพฤติกรรมเด่น / ข้อเสนอแนะครู</th>
                    </tr>
                  </thead>
                  <tbody>
                    {students.map(student => {
                      const d = drafts[student.id] || emptyDraft()
                      return (
                        <tr key={student.id}>
                          <td style={{ textAlign: 'center' }}>{student.student_number}</td>
                          <td>
                            <strong>{`${student.prefix || ''}${student.first_name} ${student.last_name}`.trim()}</strong>
                          </td>
                          <td>
                            <input
                              className="form-input"
                              type="number"
                              step="0.1"
                              min="0"
                              disabled={!canEdit}
                              value={d.weight_kg}
                              onChange={e => setStudentField(student.id, 'weight_kg', e.target.value)}
                            />
                          </td>
                          <td>
                            <input
                              className="form-input"
                              type="number"
                              step="0.1"
                              min="0"
                              disabled={!canEdit}
                              value={d.height_cm}
                              onChange={e => setStudentField(student.id, 'height_cm', e.target.value)}
                            />
                          </td>
                          <td>
                            <input
                              className="form-input"
                              type="number"
                              min="0"
                              disabled={!canEdit}
                              value={d.days_present}
                              onChange={e => setStudentField(student.id, 'days_present', e.target.value)}
                            />
                          </td>
                          <td>
                            <input
                              className="form-input"
                              type="number"
                              min="0"
                              disabled={!canEdit}
                              value={d.days_total}
                              onChange={e => setStudentField(student.id, 'days_total', e.target.value)}
                            />
                          </td>
                          <td>
                            <textarea
                              className="form-input"
                              rows={2}
                              disabled={!canEdit}
                              placeholder="เช่น ร่าเริงแจ่มใส กล้าแสดงออก ชอบทำกิจกรรมศิลปะ"
                              value={d.teacher_note}
                              onChange={e => setStudentField(student.id, 'teacher_note', e.target.value)}
                            />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="thai-table">
                  <thead>
                    <tr>
                      <th className="kg-sticky-col" style={{ width: 52, textAlign: 'center' }}>เลขที่</th>
                      <th className="kg-sticky-col" style={{ left: 52, minWidth: 185 }}>ชื่อ - นามสกุล</th>
                      {visibleStandards.map(std => (
                        <th key={std.key} style={{ minWidth: 112, textAlign: 'center' }} title={std.title}>
                          <div>{std.shortTitle}</div>
                          {canEdit && (
                            <button
                              type="button"
                              className="kg-th-bulk"
                              onClick={() => fillStandardForAll(std.key, 3)}
                            >
                              ทุกคน ดี
                            </button>
                          )}
                        </th>
                      ))}
                      <th style={{ minWidth: 96, textAlign: 'center' }}>ผลรวม</th>
                    </tr>
                  </thead>
                  <tbody>
                    {students.map(student => {
                      const d = drafts[student.id] || emptyDraft()
                      const summary = summarizeKindergartenStudent(d.scores)
                      const badgeCls = summary.overallLevel === 3
                        ? 'badge badge-success'
                        : summary.overallLevel === 2
                          ? 'badge badge-warning'
                          : summary.overallLevel === 1
                            ? 'badge badge-danger'
                            : 'badge'
                      return (
                        <tr key={student.id}>
                          <td className="kg-sticky-col" style={{ textAlign: 'center' }}>{student.student_number}</td>
                          <td className="kg-sticky-col" style={{ left: 52 }}>
                            <strong>{`${student.prefix || ''}${student.first_name} ${student.last_name}`.trim()}</strong>
                          </td>
                          {visibleStandards.map(std => {
                            const val = d.scores[std.key]
                            return (
                              <td key={std.key} style={{ textAlign: 'center' }}>
                                <select
                                  aria-label={`${student.first_name} ${std.shortTitle}`}
                                  className="kg-score-select"
                                  data-val={val ?? ''}
                                  disabled={!canEdit}
                                  value={val ?? ''}
                                  onChange={e => setStudentScore(student.id, std.key, e.target.value)}
                                >
                                  <option value="">—</option>
                                  {KINDERGARTEN_LEVEL_OPTIONS.map(opt => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            )
                          })}
                          <td style={{ textAlign: 'center' }}>
                            <span className={badgeCls}>{summary.overallLabel}</span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {canEdit && students.length > 0 && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
                <LoadingButton loading={saving} className="btn btn-primary" onClick={handleSave}>
                  บันทึกผลประเมินพัฒนาการ
                </LoadingButton>
              </div>
            )}
          </section>
        </>
      )}

      <AppAlertModal
        open={alert.open}
        type={alert.type}
        title={alert.title}
        message={alert.message}
        onClose={() => setAlert(a => ({ ...a, open: false }))}
      />
    </div>
  )
}
