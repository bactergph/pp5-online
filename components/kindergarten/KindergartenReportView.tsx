'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import AppAlertModal from '@/components/AppAlertModal'
import './kindergarten.css'
import {
  fetchKindergartenClassrooms,
  fetchKindergartenInit,
  fetchKindergartenReportData,
  type KindergartenClassroomOption,
  type KindergartenYearOption,
} from '@/app/(shell)/kindergarten/actions'
import {
  buildKindergartenReportHtml,
  DEFAULT_KINDERGARTEN_PRINT_LAYOUT,
  type KindergartenPrintLayout,
  type KindergartenReportSchool,
  type KindergartenReportStudent,
} from '@/lib/kindergarten-report'
import type { KindergartenEvaluationRecord } from '@/lib/kindergarten'

const STORAGE_KEY = 'jarnsek.kindergarten.printLayout.v1'

function loadLayout(): KindergartenPrintLayout {
  if (typeof window === 'undefined') return DEFAULT_KINDERGARTEN_PRINT_LAYOUT
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_KINDERGARTEN_PRINT_LAYOUT
    return { ...DEFAULT_KINDERGARTEN_PRINT_LAYOUT, ...(JSON.parse(raw) as Partial<KindergartenPrintLayout>) }
  } catch {
    return DEFAULT_KINDERGARTEN_PRINT_LAYOUT
  }
}

type ReportBundle = {
  migrationMissing: boolean
  school: KindergartenReportSchool
  yearBe: number
  classroom: { id: string; level: string; room: number; homeroomTeachers: string[] }
  students: KindergartenReportStudent[]
  records: KindergartenEvaluationRecord[]
}

export default function KindergartenReportView() {
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const [years, setYears] = useState<KindergartenYearOption[]>([])
  const [yearId, setYearId] = useState('')
  const [classrooms, setClassrooms] = useState<KindergartenClassroomOption[]>([])
  const [classroomId, setClassroomId] = useState('')
  const [termMode, setTermMode] = useState<0 | 1 | 2>(0)
  const [selectedStudentId, setSelectedStudentId] = useState('')
  const [layout, setLayout] = useState<KindergartenPrintLayout>(() => loadLayout())

  const [bundle, setBundle] = useState<ReportBundle | null>(null)
  const [loadingInit, setLoadingInit] = useState(true)
  const [loadingReport, setLoadingReport] = useState(false)
  const [error, setError] = useState('')

  const loadReport = useCallback(async (nextRoomId: string, nextYearId: string) => {
    if (!nextRoomId || !nextYearId) {
      setBundle(null)
      return
    }
    setLoadingReport(true)
    setError('')
    try {
      const data = await fetchKindergartenReportData(nextRoomId, nextYearId)
      setBundle(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'โหลดข้อมูลสมุดรายงานพัฒนาการอนุบาลไม่สำเร็จ')
    } finally {
      setLoadingReport(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void fetchKindergartenInit()
      .then(async init => {
        if (!active) return
        setYears(init.years)
        setYearId(init.activeYearId)
        setClassrooms(init.classrooms)
        const firstRoom = init.classrooms[0]?.id || ''
        setClassroomId(firstRoom)
        setLoadingInit(false)
        if (firstRoom && init.activeYearId) {
          await loadReport(firstRoom, init.activeYearId)
        }
      })
      .catch(err => {
        if (!active) return
        setLoadingInit(false)
        setError(err instanceof Error ? err.message : 'โหลดข้อมูลตั้งต้นไม่สำเร็จ')
      })
    return () => {
      active = false
    }
  }, [loadReport])

  async function handleYearChange(nextYearId: string) {
    setYearId(nextYearId)
    setSelectedStudentId('')
    setLoadingReport(true)
    try {
      const rooms = await fetchKindergartenClassrooms(nextYearId)
      setClassrooms(rooms)
      const firstRoom = rooms[0]?.id || ''
      setClassroomId(firstRoom)
      if (firstRoom) await loadReport(firstRoom, nextYearId)
      else {
        setBundle(null)
        setLoadingReport(false)
      }
    } catch (err) {
      setLoadingReport(false)
      setError(err instanceof Error ? err.message : 'โหลดห้องเรียนไม่สำเร็จ')
    }
  }

  async function handleRoomChange(nextRoomId: string) {
    setClassroomId(nextRoomId)
    setSelectedStudentId('')
    await loadReport(nextRoomId, yearId)
  }

  function updateLayout(patch: Partial<KindergartenPrintLayout>) {
    setLayout(prev => {
      const next = { ...prev, ...patch }
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Ignore private mode storage error
      }
      return next
    })
  }

  const html = useMemo(() => {
    if (!bundle || bundle.students.length === 0) return ''
    const targetStudents = selectedStudentId
      ? bundle.students.filter(s => s.id === selectedStudentId)
      : bundle.students
    if (targetStudents.length === 0) return ''

    const term1Records = new Map<string, KindergartenEvaluationRecord>()
    const term2Records = new Map<string, KindergartenEvaluationRecord>()
    for (const rec of bundle.records) {
      if (rec.term === 1) term1Records.set(rec.student_id, rec)
      else term2Records.set(rec.student_id, rec)
    }

    return buildKindergartenReportHtml({
      school: bundle.school,
      yearBe: bundle.yearBe,
      classroom: bundle.classroom,
      termMode,
      students: targetStudents,
      term1Records,
      term2Records,
      layout,
    })
  }, [bundle, selectedStudentId, termMode, layout])

  function handlePrint() {
    const win = iframeRef.current?.contentWindow
    if (!win) return
    win.focus()
    win.print()
  }

  return (
    <div className="page-stack">
      <div className="page-header">
        <div>
          <h1 className="page-title">แบบรายงานพัฒนาการเด็กปฐมวัย (A4)</h1>
          <p className="page-subtitle">
            สมุดรายงานพัฒนาการ 4 ด้าน (12 มาตรฐาน) พร้อมบันทึกครู ช่องลงนามผู้บริหาร และความเห็นผู้ปกครอง
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Link href="/kindergarten/evaluation" className="btn btn-secondary">
            กลับไปบันทึกผลประเมินพัฒนาการ
          </Link>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!html}
            onClick={handlePrint}
          >
            พิมพ์ / บันทึก PDF (A4)
          </button>
        </div>
      </div>

      {bundle?.migrationMissing && (
        <div className="data-card" style={{ padding: 20 }}>
          <strong>ยังไม่ได้ติดตั้งตารางฐานข้อมูลอนุบาล:</strong> กรุณารัน <code>supabase/migrations/122_kindergarten_evaluations.sql</code> ใน Supabase SQL Editor เพื่อดึงคะแนนประเมินที่บันทึกไว้
        </div>
      )}

      {!loadingInit && classrooms.length === 0 ? (
        <div className="data-card" style={{ padding: 28, textAlign: 'center' }}>
          <p style={{ margin: '0 0 12px', color: '#475569' }}>
            ยังไม่มีห้องเรียนระดับอนุบาล (อ.1–อ.3) ในปีการศึกษาที่เลือก
          </p>
          <Link href="/classrooms" className="btn btn-primary">
            ไปตั้งค่าห้องเรียนอนุบาล
          </Link>
        </div>
      ) : (
        <div className="kg-report-grid">
          <aside className="kg-report-sidebar">
            <div>
              <label className="form-label" htmlFor="kgr-year">ปีการศึกษา</label>
              <select
                id="kgr-year"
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
              <label className="form-label" htmlFor="kgr-room">ห้องเรียนอนุบาล</label>
              <select
                id="kgr-room"
                className="form-input"
                value={classroomId}
                disabled={loadingInit}
                onChange={e => void handleRoomChange(e.target.value)}
              >
                {classrooms.map(r => (
                  <option key={r.id} value={r.id}>{r.level}/{r.room}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="form-label" htmlFor="kgr-term">ช่วงเวลาที่รายงาน</label>
              <select
                id="kgr-term"
                className="form-input"
                value={termMode}
                onChange={e => setTermMode(Number(e.target.value) as 0 | 1 | 2)}
              >
                <option value={0}>ทั้งปีการศึกษา (ภาคเรียนที่ 1 – 2)</option>
                <option value={1}>เฉพาะภาคเรียนที่ 1</option>
                <option value={2}>เฉพาะภาคเรียนที่ 2</option>
              </select>
            </div>

            <div>
              <label className="form-label" htmlFor="kgr-student">เลือกนักเรียน</label>
              <select
                id="kgr-student"
                className="form-input"
                value={selectedStudentId}
                onChange={e => setSelectedStudentId(e.target.value)}
              >
                <option value="">ทุกคนในห้อง ({bundle?.students.length || 0} คน)</option>
                {(bundle?.students || []).map(s => (
                  <option key={s.id} value={s.id}>
                    {s.student_number}. {`${s.prefix || ''}${s.first_name} ${s.last_name}`.trim()}
                  </option>
                ))}
              </select>
            </div>

            <hr style={{ border: 0, borderTop: '1px solid #e2e8f0', width: '100%', margin: '4px 0' }} />

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 40, cursor: 'pointer', fontSize: 13.5 }}>
              <input
                type="checkbox"
                checked={layout.showViceDirector}
                onChange={e => updateLayout({ showViceDirector: e.target.checked })}
              />
              <span>แสดงช่องลงนามรองวิชาการ</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 40, cursor: 'pointer', fontSize: 13.5 }}>
              <input
                type="checkbox"
                checked={layout.showParentSignature}
                onChange={e => updateLayout({ showParentSignature: e.target.checked })}
              />
              <span>แสดงช่องความเห็นผู้ปกครอง</span>
            </label>

            <label className="form-label" style={{ margin: 0 }}>
              ขอบกระดาษ: {layout.marginMm} มม.
              <input
                type="range"
                min={8}
                max={22}
                step={1}
                value={layout.marginMm}
                onChange={e => updateLayout({ marginMm: Number(e.target.value) })}
                style={{ width: '100%' }}
              />
            </label>

            <label className="form-label" style={{ margin: 0 }}>
              ขนาดฟอนต์: {layout.fontSizePt} pt
              <input
                type="range"
                min={11.5}
                max={16.5}
                step={0.5}
                value={layout.fontSizePt}
                onChange={e => updateLayout({ fontSizePt: Number(e.target.value) })}
                style={{ width: '100%' }}
              />
            </label>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => updateLayout(DEFAULT_KINDERGARTEN_PRINT_LAYOUT)}
            >
              รีเซ็ตค่ากระดาษมาตรฐาน
            </button>
          </aside>

          <div>
            {loadingReport ? (
              <div className="data-card" style={{ padding: 48, textAlign: 'center', color: '#64748b' }}>
                กำลังเตรียมตัวอย่างเอกสาร A4...
              </div>
            ) : html ? (
              <iframe
                ref={iframeRef}
                title="ตัวอย่างแบบรายงานพัฒนาการเด็กปฐมวัย A4"
                srcDoc={html}
                className="kg-preview-frame"
              />
            ) : (
              <div className="data-card" style={{ padding: 48, textAlign: 'center', color: '#64748b' }}>
                ยังไม่มีนักเรียนในห้องที่เลือก
              </div>
            )}
          </div>
        </div>
      )}

      <AppAlertModal
        open={Boolean(error)}
        type="error"
        title="โหลดรายงานไม่สำเร็จ"
        message={error}
        onClose={() => setError('')}
      />
    </div>
  )
}
