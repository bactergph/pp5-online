'use client'
import './attendance-roster.css'
import type { AcademicBand } from '@/lib/secondary-academic'
import { setAcademicMonth, calendarYearBe } from '@/lib/academic-month'
import { Fragment, useEffect, useMemo, useRef, useState, useTransition, type CSSProperties } from 'react'
import { useSearchParams } from 'next/navigation'
import { flushSync } from 'react-dom'
import {
  clearActivityDoneColumn,
  clearActivityMonth,
  clearDailyAttendanceMonth,
  clearDailyPresentColumn,
  fetchClassroomAdminContext,
  fetchHealthInspection,
  fillActivityDoneAll,
  fillActivityDoneColumn,
  fillDailyPresentAll,
  fillDailyPresentColumn,
  fetchHomeroomActivityNotes,
  fetchMonthlyActivity,
  fetchMonthlyAttendance,
  fetchWeightHeight,
  saveHealthInspection,
  saveMonthlyActivity,
  saveMonthlyAttendance,
  saveWeightHeight,
} from '@/app/classroom-admin/actions'
import ClassroomDocumentHtmlPreview from '@/components/classroom-admin/ClassroomDocumentHtmlPreview'
import ClassroomAdminPrintLayoutTuner, { useClassroomAdminPrintLayoutsState } from '@/components/classroom-admin/ClassroomAdminPrintLayoutTuner'
import { CLASSROOM_ADMIN_PRINT_STYLES, classroomAdminPrintStyles } from '@/components/classroom-admin/classroom-admin-print-styles'
import { waitForReportFonts } from '@/lib/report-font-faces'
import { downscaleImageUrl } from '@/lib/downscale-image-url'
import {
  classroomAdminSectionLayoutStyle,
  saveClassroomAdminPrintLayouts,
  type ClassroomAdminPrintSection,
} from '@/lib/classroom-admin-print-layout'
import { ClassroomAdminPrintLayoutsProvider } from '@/lib/classroom-admin-print-layout-context'
import {
  directorActingPositionLine,
  directorDisplayName,
  directorSchoolLine,
} from '@/lib/school-director'
import {
  classroomAdminStandardTableWidthStyle,
  classroomAdminWeightHeightTableWidthStyle,
} from '@/lib/classroom-admin-standard-table-columns'
import {
  fetchClassroomAdminExportContext,
  fetchClassroomAdminExportData,
  fetchClassroomAdminExportSignatures,
} from '@/app/(shell)/export/classroom-admin/actions'
import { buildDailyAttendancePdfBlob, type MonthlyJsPdfReportType } from '@/lib/jspdf-daily-attendance'
import {
  buildStandardClassroomAdminPdfBlob,
  type StandardJsPdfReportType,
} from '@/lib/jspdf-classroom-admin-standard'
import { enqueueFileExport } from '@/lib/pdf/pdf-export-queue'
import { scopeDocumentPreviewPath } from '@/lib/document-preview-popup'
import { resolveClassroomAdminDocumentTitle } from '@/lib/classroom-admin-document-titles'
import { CLASSROOM_ADMIN_CHECK_MARK, classroomAdminDoneMark } from '@/lib/classroom-admin-check-mark'
import ClassroomAdminCheckMark, { isClassroomAdminDrawnCheck } from '@/components/classroom-admin/ClassroomAdminCheckMark'
import {
  DAILY_BLANK,
  DAILY_STATUS_LABELS,
  dailyAttendanceToday,
  dailyCellText,
  isDailyBlank,
  nextDailyDisplay,
  resolveDailyStatus,
  summarizeDailyStatuses,
  toDailyDb,
} from '@/lib/daily-attendance'
import {
  PRINT_STUDENTS_PER_PAGE,
  chunkStudentsForPrintPages,
  printPageRowCount,
} from '@/lib/print-student-pages'
import { useAppAlert } from '@/lib/use-app-alert'
import { HomeroomDayDialog } from '@/components/classroom-admin/HomeroomActivityBar'
import { homeroomDayAttendance } from '@/lib/homeroom-activity'
import StudentValueCell from '@/components/classroom-admin/StudentValueCell'
import StudentValueSummary from '@/components/classroom-admin/StudentValueSummary'
import NameColumnHandle, { useNameColumnWidth } from '@/components/table/NameColumnHandle'
import DocumentSignaturePanel from '@/components/sign/DocumentSignaturePanel'
import PersonalHomeroomPanel from '@/components/classroom-admin/PersonalHomeroomPanel'

function attendanceDayAllLabel(busy: boolean, clearing: boolean) {
  if (busy) return clearing ? 'ลบ...' : 'บันทึก...'
  return (
    <>
      <span>{clearing ? 'ไม่มา' : 'มา'}</span>
      <span>ทุกคน</span>
    </>
  )
}

type Year = { id: string; year_be: number; is_active: boolean }
type Classroom = {
  id: string
  level: string
  room: number
  academic_year_id: string
  student_count: number
  homeroom_teacher_name?: string
  homeroom_teacher2_name?: string
}
type Student = {
  id: string
  student_number: number
  prefix: string | null
  first_name: string
  last_name: string
  gender: string | null
  birth_date?: string | null
  status: string | null
}
type Mode = 'attendance' | 'activity' | 'weightHeight' | 'healthInspection'
type AttendanceStatus = 'ม' | 'ป' | 'ล' | 'ข' | typeof DAILY_BLANK
type ActivityType = 'saving' | 'merit' | 'milk' | 'cleaning' | 'brushing' | 'lunch'
type InspectionField = 'nails' | 'hair' | 'ears' | 'nose' | 'teeth' | 'skin' | 'clothes'
type Holiday = { date: string; name?: string | null }
type WeekendSchoolDay = { date: string; name?: string | null }

type Props = {
  educationBand?: AcademicBand
  mode: Mode
  title: string
  description: string
  activityType?: ActivityType
  activityLabel?: string
}

type AttendanceToolbarPendingAction = 'fill' | 'delete' | null
type AttendanceConfirmPhase = 'idle' | 'countdown' | 'armed'

const ATTENDANCE_OPTIONS = [
  { value: 'ม', label: 'มา (✓)' },
  { value: 'ล', label: 'ลากิจ' },
  { value: 'ป', label: 'ลาป่วย' },
  { value: 'ข', label: 'ขาด' },
  { value: DAILY_BLANK, label: 'ช่องว่าง' },
]
const MONTHS = [
  { value: 1, label: 'มกราคม' }, { value: 2, label: 'กุมภาพันธ์' }, { value: 3, label: 'มีนาคม' },
  { value: 4, label: 'เมษายน' }, { value: 5, label: 'พฤษภาคม' }, { value: 6, label: 'มิถุนายน' },
  { value: 7, label: 'กรกฎาคม' }, { value: 8, label: 'สิงหาคม' }, { value: 9, label: 'กันยายน' },
  { value: 10, label: 'ตุลาคม' }, { value: 11, label: 'พฤศจิกายน' }, { value: 12, label: 'ธันวาคม' },
]
const ATTENDANCE_TERMS = [
  { value: 1 as const, label: 'เทอม 1', startMonth: 5, months: [5, 6, 7, 8, 9, 10] },
  { value: 2 as const, label: 'เทอม 2', startMonth: 11, months: [11, 12, 1, 2, 3] },
]
const MONTH_SHORT_LABELS: Record<number, string> = {
  1: 'ม.ค.',
  2: 'ก.พ.',
  3: 'มี.ค.',
  4: 'เม.ย.',
  5: 'พ.ค.',
  6: 'มิ.ย.',
  7: 'ก.ค.',
  8: 'ส.ค.',
  9: 'ก.ย.',
  10: 'ต.ค.',
  11: 'พ.ย.',
  12: 'ธ.ค.',
}
const WEEKDAYS = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']
const INSPECTION_FIELDS: { key: InspectionField; label: string }[] = [
  { key: 'nails', label: 'เล็บ' },
  { key: 'hair', label: 'ผม' },
  { key: 'ears', label: 'หู' },
  { key: 'nose', label: 'จมูก' },
  { key: 'teeth', label: 'ฟัน' },
  { key: 'skin', label: 'ผิวหนัง' },
  { key: 'clothes', label: 'เสื้อผ้า' },
]
const ATTENDANCE_SYNCED_ACTIVITY_TYPES: ActivityType[] = ['brushing', 'milk', 'lunch', 'cleaning']

function today() {
  return dailyAttendanceToday()
}

function currentMonthKey() {
  return today().slice(0, 7)
}

function currentMonth() {
  return new Date().getMonth() + 1
}

function studentName(student: Student) {
  const prefix = (student.prefix || '').trim()
  const name = `${student.first_name} ${student.last_name}`.trim()
  return prefix ? `${prefix}${name}` : name
}

function currentClassLabel(classrooms: Classroom[], classroomId: string) {
  const classroom = classrooms.find(c => c.id === classroomId)
  return classroom ? `${classroom.level}/${classroom.room}` : 'ยังไม่เลือกห้อง'
}

function thaiMonthTitle(monthKey: string, years: Year[], yearId: string) {
  const [, monthText] = monthKey.split('-')
  const monthName = MONTHS.find(m => m.value === Number(monthText))?.label || ''
  const year = calendarYearBe(monthKey) || years.find(y => y.id === yearId)?.year_be
  return `${monthName}${year ? ` พ.ศ.${year}` : ''}`
}

function dayDate(monthKey: string, day: number) {
  return `${monthKey}-${String(day).padStart(2, '0')}`
}

function holidayColumnLabel(day: number, name: string) {
  return `วันที่ ${day}: ${name}`
}

function selectedMonthNumber(monthKey: string) {
  return Number(monthKey.split('-')[1])
}

const setMonthInKey = setAcademicMonth

function weekdayLabel(monthKey: string, day: number) {
  const [year, month] = monthKey.split('-').map(Number)
  return WEEKDAYS[new Date(year, month - 1, day).getDay()]
}

function isWeekend(monthKey: string, day: number) {
  const [year, month] = monthKey.split('-').map(Number)
  const d = new Date(year, month - 1, day).getDay()
  return d === 0 || d === 6
}

function usesAttendanceDefault(mode: Mode, activityType?: ActivityType) {
  return mode === 'activity' && Boolean(activityType && ATTENDANCE_SYNCED_ACTIVITY_TYPES.includes(activityType))
}

export default function ClassroomAdminEntry({ mode, title, description, activityType, activityLabel, educationBand }: Props) {
  const searchParams = useSearchParams()
  const printMode = searchParams.get('print') === '1'
  const documentTitle = useMemo(
    () => resolveClassroomAdminDocumentTitle({ mode, activityType }),
    [mode, activityType],
  )
  const [loading, setLoading] = useState(true)
  const [contextError, setContextError] = useState('')
  const [isPending, startTransition] = useTransition()
  const [role, setRole] = useState('')
  const [canEdit, setCanEdit] = useState(false)
  const [currentUserName, setCurrentUserName] = useState('')
  const [schoolName, setSchoolName] = useState('')
  const [schoolLogoUrl, setSchoolLogoUrl] = useState('')
  const [logoSrc, setLogoSrc] = useState('')
  const [logoResolved, setLogoResolved] = useState(true)
  const [directorNameField, setDirectorNameField] = useState('')
  const [actingDirector, setActingDirector] = useState('')
  const [actingDirectorPosition, setActingDirectorPosition] = useState('')
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false)
  const [printScale, setPrintScale] = useState(50)
  const [printRenderRequested, setPrintRenderRequested] = useState(false)
  const pendingPrintWindowRef = useRef<Window | null>(null)
  const [previewRevision,setPreviewRevision] = useState(0)
  const [layoutTunerOpen, setLayoutTunerOpen] = useState(false)
  const [layoutTunerEnabled, setLayoutTunerEnabled] = useState(true)
  const [layoutTunerSection, setLayoutTunerSection] = useState<ClassroomAdminPrintSection>('monthly')
  const [layoutSaved, setLayoutSaved] = useState(false)
  const { layouts: printLayouts, setLayouts: setPrintLayouts } = useClassroomAdminPrintLayoutsState()
  const [years, setYears] = useState<Year[]>([])
  const [classrooms, setClassrooms] = useState<Classroom[]>([])
  const [yearId, setYearId] = useState('')
  const [classroomId, setClassroomId] = useState('')
  const [date, setDate] = useState(today())
  const [attendanceAsOf, setAttendanceAsOf] = useState(today)
  useEffect(() => {
    const refresh = () => setAttendanceAsOf(today())
    const timer = window.setInterval(refresh, 60_000)
    window.addEventListener('focus', refresh)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [])
  const [monthKey, setMonthKey] = useState(currentMonthKey())
  const [term, setTerm] = useState<1 | 2>(()=>(activityType==='saving'||activityType==='merit')&&[11,12,1,2,3,4].includes(currentMonth())?2:1)
  const [month, setMonth] = useState(currentMonth())
  const [students, setStudents] = useState<Student[]>([])
  const [recordsLoadedKey, setRecordsLoadedKey] = useState('')
  const [attendanceValues, setAttendanceValues] = useState<Record<string, AttendanceStatus>>({})
  const [homeroomNotes, setHomeroomNotes] = useState<Record<string, string[]>>({})
  const [homeroomNoteDate, setHomeroomNoteDate] = useState<string | null>(null)
  const [activityValues, setActivityValues] = useState<Record<string, number>>({})
  const [monthlyAttendanceValues, setMonthlyAttendanceValues] = useState<Record<string, Record<number, AttendanceStatus>>>({})
  const [monthlyActivityValues, setMonthlyActivityValues] = useState<Record<string, Record<number, number>>>({})
  const [monthDays, setMonthDays] = useState(31)
  const [holidays, setHolidays] = useState<Holiday[]>([])
  const [weekendSchoolDays, setWeekendSchoolDays] = useState<WeekendSchoolDay[]>([])
  const [savingCells, setSavingCells] = useState<Record<string, boolean>>({})
  const [savingTeacherPercent, setSavingTeacherPercent] = useState(0)
  const [ledgerView,setLedgerView]=useState<'daily'|'summary'>('daily')
  const activityRequestRef=useRef('')
  const pendingValueSaves=useRef(new Set<Promise<unknown>>())
  const valueSaveInflight=useRef(0)
  const valueSaveFailed=useRef(false)
  const valueSaveTimer=useRef<number|null>(null)
  const [ledgerWaiting,setLedgerWaiting]=useState(false)
  const [ledgerSavedFlash,setLedgerSavedFlash]=useState(false)
  const { width: nameWidth, setWidth: setNameWidth } = useNameColumnWidth(mode === 'attendance' ? 260 : 148)
  useEffect(()=>()=>{if(valueSaveTimer.current)window.clearTimeout(valueSaveTimer.current)},[])
  const [attendanceBulkFilling, setAttendanceBulkFilling] = useState(false)
  const [attendanceClearingAll, setAttendanceClearingAll] = useState(false)
  const [attendanceFillingDays, setAttendanceFillingDays] = useState<Record<number, true>>({})
  const [attendancePendingAction, setAttendancePendingAction] = useState<AttendanceToolbarPendingAction>(null)
  const [attendanceConfirmPhase, setAttendanceConfirmPhase] = useState<AttendanceConfirmPhase>('idle')
  const [attendanceConfirmCountdown, setAttendanceConfirmCountdown] = useState(0)
  const [weightRows, setWeightRows] = useState<Record<string, { weight: string; height: string; bmi?: number | null; bmi_result?: string | null }>>({})
  const [inspectionRows, setInspectionRows] = useState<Record<string, Record<InspectionField, string>>>({})
  const weightRowsRef = useRef(weightRows)
  weightRowsRef.current = weightRows
  const { notify, clearAlert, AlertModal } = useAppAlert()

  const hasMonthlyBulkTools = mode === 'attendance'
    || (mode === 'activity' && Boolean(activityType && ATTENDANCE_SYNCED_ACTIVITY_TYPES.includes(activityType)))
  const monthlyHeaderRowSpan = hasMonthlyBulkTools ? 5 : 3
  // ไม่ใส่ date ใน request key — date ใช้เฉพาะวันตรวจวัดตอนบันทึก ไม่ใช่โหลดตาราง
  const recordsRequestKey = [classroomId, yearId, mode, activityType || '', month, monthKey, term].join('|')
  activityRequestRef.current=recordsRequestKey
  const recordsLoaded = Boolean(classroomId) && recordsLoadedKey === recordsRequestKey
  const tableLoading = Boolean(classroomId) && !recordsLoaded

  const filteredClassrooms = useMemo(
    () => classrooms.filter(c => !yearId || c.academic_year_id === yearId),
    [classrooms, yearId],
  )

  useEffect(() => {
    if (!schoolLogoUrl) {
      setLogoSrc('')
      setLogoResolved(true)
      return
    }
    let active = true
    setLogoResolved(false)
    downscaleImageUrl(schoolLogoUrl, 320)
      .then(src => { if (active) setLogoSrc(src) })
      .finally(() => { if (active) setLogoResolved(true) })
    return () => { active = false }
  }, [schoolLogoUrl])

  const schoolDirector = useMemo(() => ({
    name: schoolName,
    director_name: directorNameField,
    acting_director: actingDirector,
    acting_director_position: actingDirectorPosition,
  }), [schoolName, directorNameField, actingDirector, actingDirectorPosition])
  const directorSignName = directorDisplayName(schoolDirector, 'ยังไม่กำหนด')
  const directorSignPosition = directorActingPositionLine(schoolDirector)
  const directorSignSchool = directorSchoolLine(schoolDirector, 'ยังไม่กำหนด')

  useEffect(() => {
    const isPrint = searchParams.get('print') === '1'
    fetchClassroomAdminContext(educationBand).then(data => {
      setContextError('')
      setRole(data.role)
      setCanEdit(data.canEdit)
      setLayoutTunerEnabled(data.layoutTunerEnabled !== false)
      setCurrentUserName(data.currentUserName || '')
      setSchoolName(data.schoolName || '')
      setSchoolLogoUrl(data.schoolLogoUrl || '')
      setDirectorNameField(data.directorName || '')
      setActingDirector(data.actingDirector || '')
      setActingDirectorPosition(data.actingDirectorPosition || '')
      setYears(data.years)
      setClassrooms(data.classrooms)
      const activeYear = data.years.find((y: Year) => y.is_active) || data.years[0]
      const firstClassroom = data.classrooms.find((c: Classroom) => !activeYear || c.academic_year_id === activeYear.id) || data.classrooms[0]
      if (isPrint) {
        setYearId(searchParams.get('year') || activeYear?.id || '')
        setClassroomId(searchParams.get('classroom') || firstClassroom?.id || '')
        if (searchParams.get('monthkey')) setMonthKey(searchParams.get('monthkey')!)
        if (searchParams.get('term')) setTerm(searchParams.get('term') === '2' ? 2 : 1)
        if (searchParams.get('month')) setMonth(Number(searchParams.get('month')))
        if (searchParams.get('date')) setDate(searchParams.get('date')!)
      } else {
        setYearId(activeYear?.id || '')
        setClassroomId(firstClassroom?.id || '')
      }
      setLoading(false)
    }).catch(() => {
      setContextError('โหลดรายชื่อห้องและจำนวนนักเรียนไม่สำเร็จ กรุณาลองใหม่')
      setLoading(false)
    })
  }, [searchParams, educationBand])

  useEffect(() => {
    if (!printMode) return
    if (loading || isPending || !classroomId || students.length === 0 || !logoResolved) {
      (window as unknown as { __REPORT_READY__?: boolean }).__REPORT_READY__ = false
      return
    }
    let cancelled = false
    const markReady = async () => {
      try {
        await waitForReportFonts()
      } catch {}
      const images = Array.from(document.querySelectorAll<HTMLImageElement>('.attendance-print-sheet img'))
      await Promise.all(images.map(img => img.complete ? Promise.resolve() : new Promise<void>(resolve => {
        img.addEventListener('load', () => resolve(), { once: true })
        img.addEventListener('error', () => resolve(), { once: true })
      })))
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      await new Promise(resolve => setTimeout(resolve, 300))
      if (!cancelled) (window as unknown as { __REPORT_READY__?: boolean }).__REPORT_READY__ = true
    }
    void markReady()
    return () => { cancelled = true }
  }, [printMode, loading, isPending, classroomId, students.length, logoResolved, monthKey, term, month, date])

  useEffect(() => {
    if (!classroomId) return
    loadRecords()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classroomId, month, monthKey, term, yearId, mode, activityType])

  useEffect(() => {
    if (!hasMonthlyBulkTools) return
    setAttendancePendingAction(null)
    setAttendanceConfirmPhase('idle')
    setAttendanceConfirmCountdown(0)
    setAttendanceFillingDays({})
  }, [classroomId, monthKey, hasMonthlyBulkTools])

  useEffect(() => {
    if (!hasMonthlyBulkTools) return
    if (attendanceConfirmPhase !== 'countdown' || attendanceConfirmCountdown <= 0) return
    const timer = window.setTimeout(() => {
      if (attendanceConfirmCountdown <= 1) {
        setAttendanceConfirmPhase('armed')
        setAttendanceConfirmCountdown(0)
      } else {
        setAttendanceConfirmCountdown(attendanceConfirmCountdown - 1)
      }
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [hasMonthlyBulkTools, attendanceConfirmPhase, attendanceConfirmCountdown])

  useEffect(() => {
    if (!printRenderRequested) return
    const frame = window.requestAnimationFrame(() => {
      const printWindow = pendingPrintWindowRef.current
      pendingPrintWindowRef.current = null
      if (printWindow) printAttendanceDocument(printWindow)
      else window.print()
      setPrintRenderRequested(false)
    })
    return () => window.cancelAnimationFrame(frame)
    // printAttendanceDocument reads the committed print DOM and latest render state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printRenderRequested])

  const attendanceToolbarConfirmIdle = attendanceConfirmPhase === 'idle'

  function resetAttendanceToolbarConfirm() {
    setAttendancePendingAction(null)
    setAttendanceConfirmPhase('idle')
    setAttendanceConfirmCountdown(0)
  }

  function loadRecords() {
    clearAlert()
    const requestKey = recordsRequestKey
    startTransition(async () => {
      try {
        if (mode === 'attendance') {
          const result = await fetchMonthlyAttendance(classroomId, yearId, monthKey)
          if(activityRequestRef.current!==requestKey)return
          if (result.error) throw Error(result.error)
          setStudents(result.students)
          setMonthDays(result.days || 31)
          setHolidays(result.holidays)
          setWeekendSchoolDays(result.weekendSchoolDays || [])
          setMonthlyAttendanceValues(Object.fromEntries(result.students.map(s => [s.id, (result.records as Record<string,Record<number,AttendanceStatus>>)[s.id] || {}])))
          const notes = await fetchHomeroomActivityNotes(classroomId, monthKey)
          if (activityRequestRef.current !== requestKey) return
          if (notes.error) {
            setHomeroomNotes({})
            notify('error', notes.error)
          } else {
            setHomeroomNotes(Object.fromEntries(notes.notes.map(row => [row.activity_date, row.topics])))
          }
        } else if (mode === 'activity' && activityType) {
          const result = await fetchMonthlyActivity(classroomId, yearId, monthKey, activityType)
          if(activityRequestRef.current!==requestKey)return
          if (result.error) throw Error(result.error)
          setStudents(result.students)
          setMonthDays(result.days || 31)
          setHolidays(result.holidays)
          setWeekendSchoolDays(result.weekendSchoolDays || [])
          setMonthlyActivityValues(Object.fromEntries(result.students.map(s => [s.id, (result.records as Record<string,Record<number,number>>)[s.id] || {}])))
        } else if (mode === 'weightHeight') {
          const result = await fetchWeightHeight(classroomId, yearId, month)
          if(activityRequestRef.current!==requestKey)return
          if (result.error) throw Error(result.error)
          setStudents(result.students)
          setWeightRows(Object.fromEntries(result.students.map(s => {
            const r = (result.records as Record<string,{weight?:unknown;height?:unknown;bmi?:number|null;bmi_result?:string|null}>)[s.id]
            return [s.id, {
              weight: r?.weight != null ? String(r.weight) : '',
              height: r?.height != null ? String(r.height) : '',
              bmi: r?.bmi ?? null,
              bmi_result: r?.bmi_result ?? null,
            }]
          })))
        } else if (mode === 'healthInspection') {
          const result = await fetchHealthInspection(classroomId, yearId, term, month)
          if(activityRequestRef.current!==requestKey)return
          if (result.error) throw Error(result.error)
          setStudents(result.students)
          setInspectionRows(Object.fromEntries(result.students.map(s => {
            const r = (result.records as Record<string,Partial<Record<InspectionField,string|null>>>)[s.id]
            return [s.id, Object.fromEntries(INSPECTION_FIELDS.map(f => [f.key, r?.[f.key] || 'ผ่าน'])) as Record<InspectionField, string>]
          })))
        }
      } catch(error) {
        if(activityRequestRef.current===requestKey){setStudents([]);setMonthlyActivityValues({});setMonthlyAttendanceValues({});setHomeroomNotes({});notify('error',error instanceof Error?error.message:'โหลดข้อมูลไม่สำเร็จ')}
      } finally {
        if(activityRequestRef.current===requestKey)setRecordsLoadedKey(requestKey)
      }
    })
  }

  function parseMeasure(value: string) {
    const cleaned = value.replace(/[^\d.]/g, '')
    if (!cleaned) return null
    const num = Number(cleaned)
    return Number.isFinite(num) ? num : null
  }

  function localBmi(weight: number | null, height: number | null) {
    if (!weight || !height || height <= 0) return { bmi: null as number | null, bmi_result: null as string | null }
    const bmi = Number((weight / ((height / 100) ** 2)).toFixed(2))
    const bmi_result = bmi < 18.5 ? 'ผอม' : bmi < 23 ? 'สมส่วน' : bmi < 25 ? 'ท้วม' : 'อ้วน'
    return { bmi, bmi_result }
  }

  async function autoSaveWeightStudent(
    studentId: string,
    row: { weight: string; height: string },
    measuredDate = date,
  ) {
    if (!canEdit || !classroomId || !yearId) return
    const weight = parseMeasure(row.weight)
    const height = parseMeasure(row.height)
    const { bmi, bmi_result } = localBmi(weight, height)
    setWeightRows(prev => ({
      ...prev,
      [studentId]: {
        weight: row.weight,
        height: row.height,
        bmi,
        bmi_result,
      },
    }))
    const cellKey = `wh-${studentId}`
    markSaving(cellKey, true)
    const result = await saveWeightHeight(classroomId, yearId, month, measuredDate, [{
      student_id: studentId,
      weight,
      height,
    }])
    markSaving(cellKey, false)
    if (result.error) notify('error', result.error)
  }

  async function autoSaveHealthStudent(
    studentId: string,
    row: Record<InspectionField, string>,
    inspectedDate = date,
  ) {
    if (!canEdit || !classroomId || !yearId) return
    const payload = {
      student_id: studentId,
      nails: row.nails || 'ผ่าน',
      hair: row.hair || 'ผ่าน',
      ears: row.ears || 'ผ่าน',
      nose: row.nose || 'ผ่าน',
      teeth: row.teeth || 'ผ่าน',
      skin: row.skin || 'ผ่าน',
      clothes: row.clothes || 'ผ่าน',
    }
    const cellKey = `hi-${studentId}`
    markSaving(cellKey, true)
    const result = await saveHealthInspection(classroomId, yearId, term, month, inspectedDate, [payload])
    markSaving(cellKey, false)
    if (result.error) notify('error', result.error)
  }

  async function autoSaveMeasuredDate(nextDate: string) {
    if (!canEdit || !classroomId || !yearId || mode !== 'weightHeight') return
    const rows = students
      .map(student => {
        const row = weightRows[student.id]
        if (!row) return null
        const weight = parseMeasure(row.weight)
        const height = parseMeasure(row.height)
        if (weight == null && height == null && row.bmi == null) return null
        return { student_id: student.id, weight, height }
      })
      .filter((row): row is { student_id: string; weight: number | null; height: number | null } => Boolean(row))
    if (rows.length === 0) return
    const result = await saveWeightHeight(classroomId, yearId, month, nextDate, rows)
    if (result.error) notify('error', result.error)
  }

  const days = useMemo(() => Array.from({ length: monthDays }, (_, i) => i + 1), [monthDays])
  const holidayMap = useMemo(() => Object.fromEntries(holidays.map(h => [h.date, h.name])), [holidays])
  const weekendSchoolDayMap = useMemo(() => Object.fromEntries(weekendSchoolDays.map(d => [d.date, d.name])), [weekendSchoolDays])
  const isOpenWeekend = (day: number) => Boolean(weekendSchoolDayMap[dayDate(monthKey, day)])
  const isClosedWeekend = (day: number) => isWeekend(monthKey, day) && !isOpenWeekend(day)
  const isSchoolDay = (day: number) => !holidayMap[dayDate(monthKey, day)] && !isClosedWeekend(day)
  const activeDays = days.filter(day => isSchoolDay(day))
  const isMonthlyMode = mode === 'attendance' || mode === 'activity'
  const isAttendanceDefaultMode = usesAttendanceDefault(mode, activityType)
  const selectedMonth = selectedMonthNumber(monthKey)
  const attendanceTerm = selectedMonth >= 5 && selectedMonth <= 10 ? 1 : 2
  const homeroomReportDays = useMemo(() => {
    if (mode !== 'attendance') return []
    return days.filter(day => !isClosedWeekend(day)).map(day => ({
      date: dayDate(monthKey, day),
      counts: homeroomDayAttendance(students.map(student => monthlyAttendanceValues[student.id]?.[day]), dayDate(monthKey, day), attendanceAsOf),
    }))
  }, [mode, days, monthKey, students, monthlyAttendanceValues, attendanceAsOf, holidays, weekendSchoolDays])
  const boardTerm = mode === 'attendance' ? attendanceTerm : term
  const boardMonth = isMonthlyMode ? selectedMonth : month
  const boardMonthTabs = mode === 'weightHeight'
    ? MONTHS.map(item => item.value)
    : ATTENDANCE_TERMS.find(item => item.value === boardTerm)?.months || ATTENDANCE_TERMS[0].months

  useEffect(() => {
    const active = document.querySelector<HTMLElement>(`.classroom-admin-month-tab[data-month-tab="${boardMonth}"]`)
    active?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' })
  }, [boardMonth, boardTerm])

  const isStandardFixedColMode = mode === 'weightHeight' || mode === 'healthInspection'
  const selectedClassroom = classrooms.find(c => c.id === classroomId)
  const homeroomTeacherName = [
    selectedClassroom?.homeroom_teacher_name,
    selectedClassroom?.homeroom_teacher2_name,
  ].filter(Boolean).join(' / ') || (role === 'teacher' ? currentUserName : '')
  const printLayoutSection: ClassroomAdminPrintSection = isMonthlyMode ? 'monthly' : 'standard'
  const printLayoutStyle = classroomAdminSectionLayoutStyle(printLayoutSection, printLayouts[printLayoutSection])
  const printBlankRowCount = isMonthlyMode ? Math.max(0, printLayouts.monthly.minBlankRows - students.length) : 0
  const printRows = isMonthlyMode
    ? [
        ...students.map((student, index) => ({ type: 'student' as const, student, number: student.student_number || index + 1 })),
        ...Array.from({ length: printBlankRowCount }, (_, index) => ({ type: 'blank' as const, number: students.length + index + 1 })),
      ]
    : []
  // หน้าจอแสดงเฉพาะนักเรียนจริง — แถวว่างเป็นของงานพิมพ์เท่านั้น
  const interactiveBodyRows = students.map((student, index) => ({
    type: 'student' as const,
    student,
    number: student.student_number || index + 1,
  }))
  const holidayRowSpan = students.length

  function renderMonthlyDayCells(bodyRowIndex: number, student: Student | null) {
    return days.map(day => {
      const dateKey = dayDate(monthKey, day)
      const holiday = holidayMap[dateKey]
      if (holiday) {
        if (bodyRowIndex < holidayRowSpan) {
          if (bodyRowIndex > 0) return null
          return (
            <td
              key={day}
              rowSpan={holidayRowSpan}
              className="classroom-admin-month-td classroom-admin-holiday-td is-holiday"
              title={holidayColumnLabel(day, holiday)}
            >
              <div className="classroom-admin-holiday-stack">
                <span className="classroom-admin-holiday-name">{holiday}</span>
              </div>
            </td>
          )
        }
        return (
          <td key={day} className="classroom-admin-month-td">
            {'\u00a0'}
          </td>
        )
      }
      return (
        <td key={day} className="classroom-admin-month-td">
          {student ? renderMonthCell(student, day) : '\u00a0'}
        </td>
      )
    })
  }

  function renderPrintDayCells(
    bodyRowIndex: number,
    row: (typeof printRows)[number] | null,
    pageHolidayRowSpan: number,
  ) {
    return days.map(day => {
      const dateKey = dayDate(monthKey, day)
      const holiday = holidayMap[dateKey]
      if (holiday) {
        if (bodyRowIndex < pageHolidayRowSpan) {
          if (bodyRowIndex > 0) return null
          return (
            <td
              key={day}
              rowSpan={pageHolidayRowSpan}
              className="attendance-print-status-cell attendance-print-holiday-cell is-holiday"
              title={holidayColumnLabel(day, holiday)}
            >
              <div className="attendance-print-holiday-stack">
                <span className="attendance-print-holiday-name">{holiday}</span>
              </div>
            </td>
          )
        }
        return <td key={day} className="attendance-print-empty-cell">&nbsp;</td>
      }

      if (!row || row.type === 'blank') {
        return <td key={day} className="attendance-print-empty-cell">&nbsp;</td>
      }

      const closedWeekend = isClosedWeekend(day)
      const openWeekend = isOpenWeekend(day)
      const schoolDay = isSchoolDay(day)
      const attendanceValue = mode === 'attendance' && schoolDay ? (attendanceDisplayValue(row.student.id, day) || '') : ''
      const activityValue = mode === 'activity' && schoolDay ? (monthlyActivityValues[row.student.id]?.[day] ?? 0) : 0
      const displayValue = mode === 'attendance'
        ? attendanceValue
        : (activityType === 'saving' || activityType === 'merit')
          ? (activityValue ? String(activityValue) : '')
          : classroomAdminDoneMark(activityValue)
      const attendanceClass = mode === 'attendance' && attendanceValue
        ? (attendanceValue === 'ม' ? 'attendance-print-status-present' : `attendance-print-status-${attendanceValue}`)
        : mode === 'activity' && displayValue === CLASSROOM_ADMIN_CHECK_MARK
          ? 'attendance-print-status-present'
          : ''
      return (
        <td
          key={day}
          className={[
            'attendance-print-status-cell',
            attendanceClass,
            closedWeekend ? 'is-weekend' : '',
            openWeekend ? 'is-open-weekend' : '',
          ].filter(Boolean).join(' ')}
        >
          {isClassroomAdminDrawnCheck(displayValue) ? <ClassroomAdminCheckMark /> : displayValue}
        </td>
      )
    })
  }
  const termLabel = `ภาคเรียนที่ ${attendanceTerm}`
  const isSavingMode = mode === 'activity' && activityType === 'saving'
  const isMeritMode = mode === 'activity' && activityType === 'merit'
  const isNumericMode = isSavingMode || isMeritMode
  const nameColVars = { '--name-col': `${nameWidth}px` } as CSSProperties
  const hasActivitySummary = mode === 'activity' && Boolean(activityType && activityType !== 'saving')
  const savingDayColWidth = isNumericMode ? 56 : 32
  const savingStats = isSavingMode
    ? (() => {
        const rows = students.map(student => {
          const total = activeDays.reduce((sum, day) => sum + Number(monthlyActivityValues[student.id]?.[day] || 0), 0)
          const teacherSupport = Math.round(total * savingTeacherPercent) / 100
          return {
            studentId: student.id,
            total,
            teacherSupport,
            netTotal: total + teacherSupport,
            rank: 0,
          }
        })
        const sorted = [...rows].sort((a, b) => b.total - a.total)
        let lastTotal: number | null = null
        let lastRank = 0
        sorted.forEach((row, index) => {
          if (lastTotal === null || row.total !== lastTotal) {
            lastRank = index + 1
            lastTotal = row.total
          }
          row.rank = row.total > 0 ? lastRank : 0
        })
        const ranked = new Map(sorted.map(row => [row.studentId, row]))
        const roomTotal = rows.reduce((sum, row) => sum + row.total, 0)
        const teacherTotal = rows.reduce((sum, row) => sum + row.teacherSupport, 0)
        return {
          rows: ranked,
          roomTotal,
          teacherTotal,
          netTotal: roomTotal + teacherTotal,
          saverCount: rows.filter(row => row.total > 0).length,
        }
      })()
    : null

  function setMonthlyAttendance(studentId: string, day: number, status: AttendanceStatus) {
    setMonthlyAttendanceValues(prev => {
      if (status === 'ม') {
        if (!prev[studentId] || !(day in prev[studentId])) return prev
        const row = { ...prev[studentId] }
        delete row[day]
        const next = { ...prev }
        if (Object.keys(row).length === 0) delete next[studentId]
        else next[studentId] = row
        return next
      }
      return {
        ...prev,
        [studentId]: { ...(prev[studentId] || {}), [day]: status },
      }
    })
  }

  function setMonthlyActivity(studentId: string, day: number, value: number) {
    setMonthlyActivityValues(prev => ({
      ...prev,
      [studentId]: { ...(prev[studentId] || {}), [day]: value },
    }))
  }

  function markSaving(cellKey: string, saving: boolean) {
    setSavingCells(prev => {
      const next = { ...prev }
      if (saving) next[cellKey] = true
      else delete next[cellKey]
      return next
    })
  }

  async function autoSaveAttendance(studentId: string, day: number, status: AttendanceStatus) {
    const cellKey = `${studentId}-${day}`
    setMonthlyAttendance(studentId, day, status)
    markSaving(cellKey, true)
    const result = await saveMonthlyAttendance(classroomId, monthKey, [{ student_id: studentId, day, status }])
    markSaving(cellKey, false)
    if (result.error) notify('error', result.error)
  }

  function markDayFilling(day: number, filling: boolean) {
    setAttendanceFillingDays(prev => {
      if (filling) return { ...prev, [day]: true }
      if (!(day in prev)) return prev
      const next = { ...prev }
      delete next[day]
      return next
    })
  }

  function dayHasSavedData(day: number) {
    if (mode === 'attendance') {
      return students.some(student => monthlyAttendanceValues[student.id]?.[day] !== undefined)
    }
    return students.some(student => (monthlyActivityValues[student.id]?.[day] ?? 0) === 1)
  }

  /** attendance: มีแถว (ข/ล/ป/ช่องว่าง/ม) → ลบแถวให้เป็นมา; ไม่มีแถว → ตั้งขทุกคน */
  function dayColumnClearing(day: number) {
    const saved = dayHasSavedData(day)
    return mode === 'attendance' ? !saved : saved
  }

  async function toggleMonthlyDayPresent(day: number) {
    if (!canEdit || !classroomId || !hasMonthlyBulkTools || attendanceBulkFilling || attendanceClearingAll || !attendanceToolbarConfirmIdle) return
    if (!isSchoolDay(day)) return
    if ((mode === 'attendance' || isAttendanceDefaultMode) && dayDate(monthKey, day) > attendanceAsOf) return
    if (attendanceFillingDays[day]) return
    const cellKeys = students.map(student => `${student.id}-${day}`)
    const clearing = dayColumnClearing(day)
    markDayFilling(day, true)
    setSavingCells(prev => ({
      ...prev,
      ...Object.fromEntries(cellKeys.map(key => [key, true])),
    }))
    clearAlert()
    let saved = false
    try {
      const result = mode === 'attendance'
        ? (clearing
          ? await clearDailyPresentColumn(classroomId, monthKey, day)
          : await fillDailyPresentColumn(classroomId, monthKey, day))
        : (clearing
          ? await clearActivityDoneColumn(classroomId, monthKey, term, activityType!, day)
          : await fillActivityDoneColumn(classroomId, monthKey, term, activityType!, day))
      if (result.error) {
        notify('error', result.error)
        return
      }
      saved = true
      flushSync(() => {
        if (mode === 'attendance') {
          setMonthlyAttendanceValues(prev => {
            const next = { ...prev }
            for (const student of students) {
              if (clearing) {
                next[student.id] = { ...(next[student.id] || {}), [day]: 'ข' }
              } else if (next[student.id]) {
                const row = { ...next[student.id] }
                delete row[day]
                if (Object.keys(row).length === 0) delete next[student.id]
                else next[student.id] = row
              }
            }
            return next
          })
        } else {
          setMonthlyActivityValues(prev => {
            const next = { ...prev }
            for (const student of students) {
              next[student.id] = { ...(next[student.id] || {}), [day]: clearing ? 0 : 1 }
            }
            return next
          })
        }
        setSavingCells(prev => {
          const next = { ...prev }
          for (const key of cellKeys) delete next[key]
          return next
        })
        markDayFilling(day, false)
      })
    } catch (err) {
      notify('error', err instanceof Error ? err.message : (clearing ? 'ลบข้อมูลไม่สำเร็จ' : 'บันทึกมาทุกคนไม่สำเร็จ'))
    } finally {
      if (!saved) {
        setSavingCells(prev => {
          const next = { ...prev }
          for (const key of cellKeys) delete next[key]
          return next
        })
        markDayFilling(day, false)
      }
    }
  }

  function requestMonthlyFillAll() {
    if (!canEdit || !hasMonthlyBulkTools || attendanceBulkFilling || attendanceClearingAll || !attendanceToolbarConfirmIdle) return
    const ok = window.confirm(
      mode === 'attendance'
        ? 'ยืนยันลบแถวทั้งเดือน (ขาด/ลา/ป่วย/ช่องว่าง) ให้เป็นมาทุกคน (ไม่มีแถว)?'
        : `ยืนยันบันทึก ${CLASSROOM_ADMIN_CHECK_MARK} ให้ทุกช่องที่ยังว่างในเดือนนี้?`,
    )
    if (!ok) return
    setAttendancePendingAction('fill')
    setAttendanceConfirmPhase('countdown')
    setAttendanceConfirmCountdown(3)
  }

  async function executeMonthlyFillAll() {
    if (!canEdit || !classroomId || !hasMonthlyBulkTools || attendanceBulkFilling) return
    if (attendanceConfirmPhase !== 'armed' || attendancePendingAction !== 'fill') return
    setAttendanceBulkFilling(true)
    clearAlert()
    try {
      const result = mode === 'attendance'
        ? await fillDailyPresentAll(classroomId, monthKey)
        : await fillActivityDoneAll(classroomId, monthKey, term, activityType!)
      if (result.error) {
        notify('error', result.error)
        return
      }
      if (mode === 'attendance') {
        setMonthlyAttendanceValues(Object.fromEntries(students.map(student => [student.id, {}])))
      }
      resetAttendanceToolbarConfirm()
      loadRecords()
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'บันทึกทั้งหมดไม่สำเร็จ')
    } finally {
      setAttendanceBulkFilling(false)
    }
  }

  function handleMonthlyFillAllClick() {
    if (attendanceConfirmPhase === 'idle') {
      requestMonthlyFillAll()
      return
    }
    if (attendanceConfirmPhase === 'armed' && attendancePendingAction === 'fill') {
      void executeMonthlyFillAll()
    }
  }

  function monthlyFillAllButtonLabel() {
    if (attendanceBulkFilling && attendancePendingAction === 'fill') return 'กำลังบันทึก...'
    if (attendancePendingAction === 'fill' && attendanceConfirmPhase === 'countdown' && attendanceConfirmCountdown > 0) {
      return `บันทึกในอีก ${attendanceConfirmCountdown}...`
    }
    if (attendancePendingAction === 'fill' && attendanceConfirmPhase === 'armed') return 'กดอีกครั้งเพื่อบันทึก'
    return 'เช็คมาทั้งหมด'
  }

  function requestMonthlyDeleteAll() {
    if (!canEdit || !hasMonthlyBulkTools || attendanceBulkFilling || attendanceClearingAll || !attendanceToolbarConfirmIdle) return
    const ok = window.confirm(
      mode === 'attendance'
        ? 'ยืนยันลบทั้งหมด → ใส่ช่องว่างทุกคนทุกวันเปิดสอน?\n(ช่องว่างที่เก็บ ≠ มา)\n\nการลบไม่สามารถย้อนกลับได้'
        : `ยืนยันลบข้อมูล${activityLabel || title}ทั้งหมดในเดือนนี้?\n\nการลบไม่สามารถย้อนกลับได้`,
    )
    if (!ok) return
    setAttendancePendingAction('delete')
    setAttendanceConfirmPhase('countdown')
    setAttendanceConfirmCountdown(3)
  }

  async function executeMonthlyDeleteAll() {
    if (!canEdit || !classroomId || !hasMonthlyBulkTools || attendanceClearingAll) return
    if (attendanceConfirmPhase !== 'armed' || attendancePendingAction !== 'delete') return
    setAttendanceClearingAll(true)
    clearAlert()
    try {
      const result = mode === 'attendance'
        ? await clearDailyAttendanceMonth(classroomId, monthKey)
        : await clearActivityMonth(classroomId, monthKey, term, activityType!)
      if (result.error) {
        notify('error', result.error)
        return
      }
      if (mode === 'attendance') {
        setMonthlyAttendanceValues(Object.fromEntries(
          students.map(student => [student.id, Object.fromEntries(activeDays.map(day => [day, DAILY_BLANK as AttendanceStatus]))]),
        ))
      } else {
        setMonthlyActivityValues(Object.fromEntries(
          students.map(student => [student.id, Object.fromEntries(activeDays.map(day => [day, 0]))]),
        ))
      }
      resetAttendanceToolbarConfirm()
      loadRecords()
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'ลบข้อมูลไม่สำเร็จ')
    } finally {
      setAttendanceClearingAll(false)
    }
  }

  function handleMonthlyDeleteAllClick() {
    if (attendanceConfirmPhase === 'idle') {
      requestMonthlyDeleteAll()
      return
    }
    if (attendanceConfirmPhase === 'armed' && attendancePendingAction === 'delete') {
      void executeMonthlyDeleteAll()
    }
  }

  function monthlyDeleteAllButtonLabel() {
    if (attendanceClearingAll) return 'กำลังลบ...'
    if (attendancePendingAction === 'delete' && attendanceConfirmPhase === 'countdown' && attendanceConfirmCountdown > 0) {
      return `ลบในอีก ${attendanceConfirmCountdown}...`
    }
    if (attendancePendingAction === 'delete' && attendanceConfirmPhase === 'armed') return 'กดอีกครั้งเพื่อลบ'
    return 'ลบทั้งหมด'
  }

  function noteLedgerSaved() {
    if (valueSaveTimer.current) window.clearTimeout(valueSaveTimer.current)
    setLedgerSavedFlash(true)
    valueSaveTimer.current = window.setTimeout(() => {
      setLedgerSavedFlash(false)
      valueSaveTimer.current = null
    }, 1800)
  }

  async function autoSaveActivity(studentId: string, day: number, value: number) {
    if (!activityType) return false
    const requestKey=recordsRequestKey,previous=monthlyActivityValues[studentId]?.[day]??0
    const cellKey = `${studentId}-${day}`
    setMonthlyActivity(studentId, day, value)
    markSaving(cellKey, true)
    valueSaveInflight.current += 1
    if (valueSaveInflight.current === 1) valueSaveFailed.current = false
    let saved = false
    try {
      const write=saveMonthlyActivity(classroomId, monthKey, term, activityType, [{ student_id: studentId, day, value }]);pendingValueSaves.current.add(write)
      let result
      try{result=await write}finally{pendingValueSaves.current.delete(write)}
      if (result.error) throw Error(result.error)
      saved = true
      return true
    }catch(error){
      valueSaveFailed.current = true
      if (valueSaveTimer.current) window.clearTimeout(valueSaveTimer.current)
      setLedgerSavedFlash(false)
      if(activityRequestRef.current===requestKey){if(isNumericMode)setMonthlyActivity(studentId,day,previous);notify('error',error instanceof Error?error.message:'บันทึกไม่สำเร็จ')}
      return false
    }finally{
      markSaving(cellKey,false)
      valueSaveInflight.current -= 1
      if (saved && valueSaveInflight.current === 0 && !valueSaveFailed.current) noteLedgerSaved()
    }
  }

  function printAttendanceDocument(printWindow: Window) {
    const container = document.querySelector('.attendance-print-only') as HTMLElement | null
    const sheets = container
      ? Array.from(container.querySelectorAll<HTMLElement>('.attendance-print-sheet'))
      : []
    if (!container || sheets.length === 0) {
      printWindow.close()
      window.print()
      return
    }

    const printTitle = `${title} ${currentClassLabel(classrooms, classroomId)} ${thaiMonthTitle(monthKey, years, yearId)}`.trim()
    const escapeHtml = (value: string) => value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;')
    const sheetsHtml = sheets.map(sheet => sheet.outerHTML).join('')
    printWindow.document.open()
    printWindow.document.write(`<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(printTitle)}</title>
  <style>${classroomAdminPrintStyles(window.location.origin)}</style>
  <style>
    body { margin: 0; background: #ffffff; }
    .attendance-print-window { display: grid; place-items: start center; padding: 0; }
  </style>
</head>
<body>
  <main class="attendance-print-window">${sheetsHtml}</main>
  <script>
    window.addEventListener('load', function () {
      window.setTimeout(function () {
        window.focus();
        window.print();
      }, 180);
    });
  </script>
</body>
</html>`)
    printWindow.document.close()
  }

  function printCurrentPage() {
    if (!classroomId || students.length === 0) {
      notify('error', 'ไม่พบข้อมูลสำหรับพิมพ์')
      return
    }
    // เปิดเมนูพิมพ์เอกสารด้วยตัวกรองเดียวกับหน้าปัจจุบัน แล้วสั่งพิมพ์อัตโนมัติ
    const params = buildExportMenuQuery({ autoprint: '1' })
    const url = `${scopeDocumentPreviewPath('/export/classroom-admin')}?${params.toString()}`
    const printWindow = window.open(url, '_blank', 'width=1200,height=800')
    if (!printWindow) {
      notify('error', 'เบราว์เซอร์บล็อกหน้าต่างพิมพ์ — อนุญาตป๊อปอัปแล้วลองอีกครั้ง')
    }
  }

  function renderPrintableAttendanceDocument({ preview = false }: { preview?: boolean } = {}) {
    const documentMetaBase = isMonthlyMode
      ? `${termLabel}  |  ห้อง ${currentClassLabel(classrooms, classroomId)}  |  เดือน${thaiMonthTitle(monthKey, years, yearId)}`
      : `ห้อง ${currentClassLabel(classrooms, classroomId)}  |  เดือน${MONTHS.find(m => m.value === month)?.label || ''}${years.find(y => y.id === yearId)?.year_be ? ` พ.ศ.${years.find(y => y.id === yearId)?.year_be}` : ''}`
    const standardTableFieldCount = INSPECTION_FIELDS.length
    const studentPages = chunkStudentsForPrintPages(students)
    const pageCount = studentPages.length

    type PrintRow =
      | { type: 'student'; student: Student; number: number }
      | { type: 'blank'; number: number }

    return (
      <Fragment>
        {studentPages.map((pageStudents, pageIndex) => {
          const pageOffset = pageIndex * PRINT_STUDENTS_PER_PAGE
          const pageLabel = pageCount > 1 ? `  |  หน้า ${pageIndex + 1}/${pageCount}` : ''
          const documentMeta = `${documentMetaBase}${pageLabel}`
          const targetRows = isMonthlyMode
            ? printPageRowCount(pageStudents.length, {
              pageSize: PRINT_STUDENTS_PER_PAGE,
              minRows: printLayouts.monthly.minBlankRows,
            })
            : pageStudents.length
          // ให้คอลัมน์วันหยุดยาวเต็มตาราง (รวมแถวว่าง) เหมือนหน้า 1
          const pageHolidayRowSpan = targetRows
          const pagePrintRows: PrintRow[] = isMonthlyMode
            ? [
                ...pageStudents.map((student, index) => ({
                  type: 'student' as const,
                  student,
                  number: student.student_number || pageOffset + index + 1,
                })),
                ...Array.from({ length: Math.max(0, targetRows - pageStudents.length) }, (_, index) => ({
                  type: 'blank' as const,
                  number: pageOffset + pageStudents.length + index + 1,
                })),
              ]
            : []

          return (
            <section
              key={`print-sheet-p${pageIndex}`}
              className={`attendance-print-sheet ${preview ? 'is-preview' : ''}`}
              style={printLayoutStyle}
            >
              <header className="attendance-print-head">
                <div className="attendance-print-logo-slot">
                  {schoolLogoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={logoSrc || schoolLogoUrl} alt="โลโก้โรงเรียน" />
                  ) : (
                    <span>ตรา</span>
                  )}
                </div>
                <div>
                  <h1>{documentTitle}</h1>
                  <div className="attendance-print-school">{schoolName || 'ชื่อโรงเรียน'}</div>
                  <p>{documentMeta}</p>
                </div>
              </header>

              {isMonthlyMode ? (
                <table className="attendance-print-table">
                  <colgroup>
                    <col className="attendance-print-number-col" />
                    <col className="attendance-print-name-col" />
                    {days.map(day => <col key={day} />)}
                    {mode === 'attendance' && (
                      <>
                        <col className="attendance-print-summary-col" />
                        <col className="attendance-print-summary-col" />
                        <col className="attendance-print-summary-col" />
                        <col className="attendance-print-summary-col" />
                      </>
                    )}
                    {hasActivitySummary && <col className="attendance-print-summary-col" />}
                    {isSavingMode && (
                      <>
                        <col className="attendance-print-summary-col" />
                        <col className="attendance-print-summary-col" />
                        <col className="attendance-print-summary-col" />
                        <col className="attendance-print-summary-col" />
                      </>
                    )}
                  </colgroup>
                  <thead>
                    <tr>
                      <th rowSpan={3}>เลขที่</th>
                      <th rowSpan={3}>ชื่อ-นามสกุล</th>
                      <th colSpan={days.length} className="attendance-print-month-title">เดือน{thaiMonthTitle(monthKey, years, yearId)}</th>
                      {mode === 'attendance' && <th colSpan={4} className="attendance-print-summary-title">สรุปผล</th>}
                      {hasActivitySummary && <th rowSpan={3} className="attendance-print-summary-title">{isMeritMode?'รวมคะแนน':'สรุปผล'}</th>}
                      {isSavingMode && <th colSpan={4} className="attendance-print-summary-title">สรุปเงินออม</th>}
                    </tr>
                    <tr>
                      {days.map(day => {
                        const dateKey = dayDate(monthKey, day)
                        const holiday = holidayMap[dateKey]
                        const closedWeekend = isClosedWeekend(day)
                        const openWeekend = isOpenWeekend(day)
                        return (
                          <th
                            key={day}
                            className={[
                              'attendance-print-day',
                              closedWeekend ? 'is-weekend' : '',
                              openWeekend ? 'is-open-weekend' : '',
                              holiday ? 'is-holiday' : '',
                            ].filter(Boolean).join(' ')}
                            title={holiday ? holidayColumnLabel(day, holiday) : undefined}
                          >
                            {day}
                          </th>
                        )
                      })}
                      {mode === 'attendance' && (
                        <>
                          <th rowSpan={2} className="attendance-print-summary-good">มา</th>
                          <th rowSpan={2} className="attendance-print-summary-sick">ป่วย</th>
                          <th rowSpan={2} className="attendance-print-summary-leave">ลา</th>
                          <th rowSpan={2} className="attendance-print-summary-absent">ขาด</th>
                        </>
                      )}
                      {isSavingMode && (
                        <>
                          <th rowSpan={2} className="attendance-print-summary-good">รวม</th>
                          <th rowSpan={2} className="attendance-print-summary-sick">ครูช่วย</th>
                          <th rowSpan={2} className="attendance-print-summary-good">สุทธิ</th>
                          <th rowSpan={2} className="attendance-print-summary-title">อันดับ</th>
                        </>
                      )}
                    </tr>
                    <tr>
                      {days.map(day => {
                        const dateKey = dayDate(monthKey, day)
                        const holiday = holidayMap[dateKey]
                        const closedWeekend = isClosedWeekend(day)
                        const openWeekend = isOpenWeekend(day)
                        return (
                          <th
                            key={`weekday-${day}`}
                            className={[
                              'attendance-print-weekday',
                              closedWeekend ? 'is-weekend' : '',
                              openWeekend ? 'is-open-weekend' : '',
                              holiday ? 'is-holiday' : '',
                            ].filter(Boolean).join(' ')}
                            title={holiday ? holidayColumnLabel(day, holiday) : undefined}
                          >
                            {weekdayLabel(monthKey, day)}
                          </th>
                        )
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {pagePrintRows.map((row, bodyRowIndex) => {
                      if (row.type === 'blank') {
                        return (
                          <tr key={`print-blank-${row.number}-p${pageIndex}`}>
                            <td>{row.number}</td>
                            <td>&nbsp;</td>
                            {renderPrintDayCells(bodyRowIndex, row, pageHolidayRowSpan)}
                            {mode === 'attendance' && (
                              <>
                                <td className="attendance-print-summary-good">&nbsp;</td>
                                <td className="attendance-print-summary-sick">&nbsp;</td>
                                <td className="attendance-print-summary-leave">&nbsp;</td>
                                <td className="attendance-print-summary-absent">&nbsp;</td>
                              </>
                            )}
                            {hasActivitySummary && <td className="attendance-print-summary-good">&nbsp;</td>}
                            {isSavingMode && (
                              <>
                                <td className="attendance-print-summary-good">&nbsp;</td>
                                <td className="attendance-print-summary-sick">&nbsp;</td>
                                <td className="attendance-print-summary-good">&nbsp;</td>
                                <td className="attendance-print-summary-title">&nbsp;</td>
                              </>
                            )}
                          </tr>
                        )
                      }

                      const summary = mode === 'attendance' ? attendanceSummary(row.student) : null
                      const routineCount = hasActivitySummary ? activityDoneCount(row.student) : null
                      const savingRow = savingStats?.rows.get(row.student.id)
                      return (
                        <tr key={`${row.student.id}-p${pageIndex}`}>
                          <td>{row.number}</td>
                          <td className="attendance-print-student-name">{studentName(row.student)}</td>
                          {renderPrintDayCells(bodyRowIndex, row, pageHolidayRowSpan)}
                          {summary && (
                            <>
                              <td className="attendance-print-summary-good">{summary['ม']}</td>
                              <td className="attendance-print-summary-sick">{summary['ป']}</td>
                              <td className="attendance-print-summary-leave">{summary['ล']}</td>
                              <td className="attendance-print-summary-absent">{summary['ข']}</td>
                            </>
                          )}
                          {routineCount !== null && (
                            <td className="attendance-print-summary-good">{routineCount || ''}</td>
                          )}
                          {isSavingMode && (
                            <>
                              <td className="attendance-print-summary-good">{savingRow?.total ? savingRow.total.toLocaleString('th-TH') : ''}</td>
                              <td className="attendance-print-summary-sick">{savingRow?.teacherSupport ? savingRow.teacherSupport.toLocaleString('th-TH') : ''}</td>
                              <td className="attendance-print-summary-good">{savingRow?.netTotal ? savingRow.netTotal.toLocaleString('th-TH') : ''}</td>
                              <td className="attendance-print-summary-title">{savingRow?.rank ? savingRow.rank : ''}</td>
                            </>
                          )}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              ) : (
                <table
                  className={`attendance-print-table attendance-print-standard-table${
                    mode === 'weightHeight'
                      ? ' attendance-print-weight-table'
                      : mode === 'healthInspection'
                        ? ' attendance-print-inspection-table'
                        : ''
                  }`}
                  style={
                    mode === 'weightHeight'
                      ? classroomAdminWeightHeightTableWidthStyle()
                      : mode === 'healthInspection'
                        ? classroomAdminStandardTableWidthStyle(standardTableFieldCount)
                        : undefined
                  }
                >
                  <colgroup>
                    {mode === 'weightHeight' ? (
                      <>
                        <col className="attendance-print-weight-number-col" />
                        <col className="attendance-print-weight-name-col" />
                        <col className="attendance-print-weight-field-col" />
                        <col className="attendance-print-weight-field-col" />
                        <col className="attendance-print-weight-field-col" />
                        <col className="attendance-print-weight-field-col" />
                      </>
                    ) : (
                      <>
                        <col className={isStandardFixedColMode ? 'attendance-print-inspection-number-col' : 'attendance-print-number-col'} />
                        <col className={isStandardFixedColMode ? 'attendance-print-inspection-name-col' : 'attendance-print-name-col'} />
                        {INSPECTION_FIELDS.map(field => (
                          <col key={field.key} className="attendance-print-inspection-field-col" />
                        ))}
                      </>
                    )}
                  </colgroup>
                  <thead>
                    <tr>
                      <th>เลขที่</th>
                      <th>ชื่อ-นามสกุล</th>
                      {mode === 'weightHeight' ? (
                        <>
                          <th>น้ำหนัก (กก.)</th>
                          <th>ส่วนสูง (ซม.)</th>
                          <th>BMI</th>
                          <th>ผล</th>
                        </>
                      ) : INSPECTION_FIELDS.map(field => <th key={field.key}>{field.label}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {pageStudents.map((student, index) => {
                      const weightRow = weightRows[student.id] || { weight: '', height: '' }
                      const inspectionRow = inspectionRows[student.id] || {}
                      return (
                        <tr key={`${student.id}-p${pageIndex}`}>
                          <td>{student.student_number || pageOffset + index + 1}</td>
                          <td className="attendance-print-student-name">{studentName(student)}</td>
                          {mode === 'weightHeight' ? (
                            <>
                              <td>{weightRow.weight || ''}</td>
                              <td>{weightRow.height || ''}</td>
                              <td>{weightRow.bmi ?? ''}</td>
                              <td>{weightRow.bmi_result || ''}</td>
                            </>
                          ) : INSPECTION_FIELDS.map(field => {
                            const value = inspectionRow[field.key] || 'ผ่าน'
                            return (
                              <td key={field.key} className={value === 'ผ่าน' ? 'attendance-print-value-done' : 'attendance-print-value-alert'}>
                                {value}
                              </td>
                            )
                          })}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}

              <footer className="attendance-print-signatures">
                <div>
                  <div className="attendance-print-sign-line">ลงชื่อ ...........................................</div>
                  <strong>( {homeroomTeacherName || 'ยังไม่กำหนด'} )</strong>
                  <span>ครูประจำชั้น</span>
                </div>
                <div>
                  <div className="attendance-print-sign-line">ลงชื่อ ...........................................</div>
                  <strong>( {directorSignName} )</strong>
                  {directorSignPosition && <span>{directorSignPosition}</span>}
                  <span>{directorSignSchool}</span>
                </div>
              </footer>
            </section>
          )
        })}
      </Fragment>
    )
  }

  async function exportAttendanceExcel() {
    const XLSX = await import('xlsx')
    const headerRows: (string | number)[][] = [
      [documentTitle],
      [schoolName || 'ชื่อโรงเรียน', isMonthlyMode ? termLabel : '', currentClassLabel(classrooms, classroomId), isMonthlyMode ? `เดือน${thaiMonthTitle(monthKey, years, yearId)}` : `เดือน${MONTHS.find(m => m.value === month)?.label || ''}`],
      [],
    ]
    const bodyRows: (string | number)[][] = isMonthlyMode
      ? [
          [
            'เลขที่',
            'ชื่อ-นามสกุล',
            ...days.map(day => String(day)),
            ...(mode === 'attendance' ? ['มา', 'ป่วย', 'ลา', 'ขาด'] : []),
            ...(hasActivitySummary ? [isMeritMode?'รวมคะแนน':'สรุปผล'] : []),
            ...(isSavingMode ? ['รวม', 'ครูช่วย', 'สุทธิ', 'อันดับ'] : []),
          ],
          [
            '',
            '',
            ...days.map(day => weekdayLabel(monthKey, day)),
            ...(mode === 'attendance' ? ['', '', '', ''] : []),
            ...(hasActivitySummary ? [''] : []),
            ...(isSavingMode ? ['', '', '', ''] : []),
          ],
          ...printRows.map(row => {
            if (row.type === 'blank') {
              return [
                row.number,
                '',
                ...days.map(() => ''),
                ...(mode === 'attendance' ? ['', '', '', ''] : []),
                ...(hasActivitySummary ? [''] : []),
                ...(isSavingMode ? ['', '', '', ''] : []),
              ]
            }
            const summary = mode === 'attendance' ? attendanceSummary(row.student) : null
            const routineCount = hasActivitySummary ? activityDoneCount(row.student) : null
            const savingRow = savingStats?.rows.get(row.student.id)
            return [
              row.number,
              studentName(row.student),
              ...days.map(day => {
                const holiday = holidayMap[dayDate(monthKey, day)]
                const schoolDay = isSchoolDay(day)
                if (holiday || !schoolDay) return ''
                if (mode === 'attendance') return attendanceDisplayValue(row.student.id, day) || ''
                const value = monthlyActivityValues[row.student.id]?.[day] ?? 0
                return (activityType === 'saving' || activityType === 'merit') ? (value || '') : classroomAdminDoneMark(value)
              }),
              ...(summary ? [summary['ม'], summary['ป'], summary['ล'], summary['ข']] : []),
              ...(routineCount !== null ? [routineCount || ''] : []),
              ...(isSavingMode ? [
                savingRow?.total || '',
                savingRow?.teacherSupport || '',
                savingRow?.netTotal || '',
                savingRow?.rank || '',
              ] : []),
            ]
          }),
        ]
      : mode === 'weightHeight'
        ? [
            ['เลขที่', 'ชื่อ-นามสกุล', 'น้ำหนัก (กก.)', 'ส่วนสูง (ซม.)', 'BMI'],
            ...students.map((student, index) => {
              const row = weightRows[student.id] || { weight: '', height: '' }
              return [student.student_number || index + 1, studentName(student), row.weight || '', row.height || '', row.bmi ? `${row.bmi} · ${row.bmi_result || '-'}` : '']
            }),
          ]
        : [
            ['เลขที่', 'ชื่อ-นามสกุล', ...INSPECTION_FIELDS.map(field => field.label)],
            ...students.map((student, index) => {
              const row = inspectionRows[student.id] || {}
              return [student.student_number || index + 1, studentName(student), ...INSPECTION_FIELDS.map(field => row[field.key] || 'ผ่าน')]
            }),
          ]
    const signatureRows = [
      [],
      ['ลงชื่อ', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', 'ลงชื่อ'],
      [homeroomTeacherName || '........................................', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', directorSignName],
      ['ครูประจำชั้น', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', directorSignPosition || directorSignSchool],
      ...(directorSignPosition ? [['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', directorSignSchool]] : []),
    ]
    const worksheet = XLSX.utils.aoa_to_sheet([...headerRows, ...bodyRows, ...signatureRows])
    worksheet['!cols'] = [
      { wch: 8 },
      { wch: 28 },
      ...(isMonthlyMode ? days.map(() => ({ wch: isNumericMode ? 6 : 4 })) : []),
      ...(mode === 'attendance' ? [{ wch: 6 }, { wch: 6 }, { wch: 6 }, { wch: 6 }] : []),
      ...(hasActivitySummary ? [{ wch: 8 }] : []),
      ...(isSavingMode ? [{ wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 8 }] : []),
      ...(mode === 'weightHeight' ? [
        { wch: 4 },
        { wch: 24 },
        { wch: 10 },
        { wch: 10 },
        { wch: 10 },
      ] : []),
      ...(mode === 'healthInspection' ? [
        { wch: 4 },
        { wch: 24 },
        ...INSPECTION_FIELDS.map(() => ({ wch: 10 })),
      ] : []),
    ]
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, documentTitle.slice(0, 31))
    const fileName = `${documentTitle}_${currentClassLabel(classrooms, classroomId)}_${isMonthlyMode ? thaiMonthTitle(monthKey, years, yearId) : MONTHS.find(m => m.value === month)?.label || ''}.xlsx`.replace(/[\\/:*?"<>|]/g, '-')
    XLSX.writeFile(workbook, fileName)
  }

  /** รายงานในเมนูพิมพ์เอกสารที่ตรงกับหน้าบันทึกปัจจุบัน */
  function exportMenuReportKey() {
    if (mode === 'attendance') return 'attendance'
    if (mode === 'activity' && activityType) return activityType
    if (mode === 'weightHeight') return 'health'
    if (mode === 'healthInspection') return 'inspection'
    return 'attendance'
  }

  /** ใช้ path/query ของ /export/classroom-admin ให้ PDF·พิมพ์ ตรงกับเมนูพิมพ์เอกสาร */
  function buildExportMenuQuery(extra?: Record<string, string>) {
    const exportMonth = isMonthlyMode ? selectedMonth : month
    const exportMonthKey = isMonthlyMode
      ? monthKey
      : setMonthInKey(monthKey || currentMonthKey(), month)
    const params = new URLSearchParams()
    params.set('classroom', classroomId)
    if (yearId) params.set('year', yearId)
    params.set('monthkey', exportMonthKey)
    params.set('term', String(boardTerm))
    params.set('months', String(exportMonth))
    params.set('reports', exportMenuReportKey())
    if (extra) {
      for (const [key, value] of Object.entries(extra)) params.set(key, value)
    }
    return params
  }

  function exportAttendancePdf() {
    if (!classroomId || students.length === 0) {
      notify('error', 'ไม่พบข้อมูลสำหรับสร้าง PDF')
      return
    }

    // เวลาเรียน + กิจวัตรรายวัน / สุขภาพ-พัฒนาการ → jsPDF ฝั่งเครื่อง + คิวดาวน์โหลด
    const jsPdfReportType: MonthlyJsPdfReportType | null =
      mode === 'attendance'
        ? 'attendance'
        : mode === 'activity' && activityType && ['brushing', 'milk', 'lunch', 'cleaning', 'saving', 'merit'].includes(activityType)
          ? (activityType as MonthlyJsPdfReportType)
          : null
    const standardJsPdfReportType: StandardJsPdfReportType | null =
      mode === 'weightHeight' ? 'health' : mode === 'healthInspection' ? 'inspection' : null

    if (jsPdfReportType || standardJsPdfReportType) {
      const exportMonth = isMonthlyMode ? selectedMonth : month
      const exportMonthKey = isMonthlyMode
        ? monthKey
        : setMonthInKey(monthKey || currentMonthKey(), month)
      const monthText = isMonthlyMode
        ? thaiMonthTitle(monthKey, years, yearId)
        : (MONTHS.find(m => m.value === month)?.label || '')
      const classLabel = currentClassLabel(classrooms, classroomId)
      const fileName = `${documentTitle}_${classLabel}_${monthText}.pdf`.replace(/[\\/:*?"<>|]/g, '-')
      const academicYearId = yearId
      const roomId = classroomId
      const exportTerm = boardTerm
      const monthlyLayout = printLayouts.monthly
      const standardLayout = printLayouts.standard
      const reportType = jsPdfReportType
      const standardReportType = standardJsPdfReportType

      enqueueFileExport({
        fileName,
        label: `${documentTitle} · ${classLabel} · ${monthText}`,
        run: async () => {
          const [ctx, dataResult, sigResult] = await Promise.all([
            fetchClassroomAdminExportContext(),
            fetchClassroomAdminExportData(roomId, academicYearId, exportMonthKey, exportTerm),
            fetchClassroomAdminExportSignatures(roomId, academicYearId, exportTerm, [exportMonth]),
          ])
          if (dataResult.error) throw new Error(dataResult.error)
          if (!dataResult.classroom || !dataResult.academicYear) {
            throw new Error('โหลดข้อมูลสำหรับสร้าง PDF ไม่สำเร็จ')
          }

          const classroom = dataResult.classroom as {
            level: string
            room: number
            homeroom_teacher_id?: string | null
            homeroom_teacher2_id?: string | null
          }
          const resolvedHomeroomName =
            (classroom.homeroom_teacher_id && ctx.teacherNameById?.[classroom.homeroom_teacher_id])
            || (classroom.homeroom_teacher2_id && ctx.teacherNameById?.[classroom.homeroom_teacher2_id])
            || 'ยังไม่กำหนด'
          const shared = {
            schoolName: ctx.school?.name || 'ชื่อโรงเรียน',
            schoolLogoUrl: ctx.school?.logo_url || null,
            yearBe: dataResult.academicYear.year_be,
            classroomLabel: `${classroom.level}/${classroom.room}`,
            homeroomTeacherName: resolvedHomeroomName,
            directorName: ctx.directorName || 'ยังไม่กำหนด',
            actingDirectorPosition: ctx.actingDirectorPosition || null,
            fileName,
          }

          if (standardReportType) {
            const pdf = await buildStandardClassroomAdminPdfBlob({
              ...shared,
              layout: standardLayout,
              sheets: [{
                reportType: standardReportType,
                monthKey: exportMonthKey,
                term: exportTerm,
                students: dataResult.students || [],
                health: standardReportType === 'health' ? (dataResult.health || {}) : undefined,
                inspection: standardReportType === 'inspection' ? (dataResult.inspection || {}) : undefined,
                signatures: sigResult.signaturesByMonth?.[exportMonth] || {},
              }],
            })
            if (!pdf.blob) throw Error('สร้างไฟล์ PDF ไม่สำเร็จ')
            return {blob:pdf.blob,fileName:pdf.fileName}
          }

          const pdf = await buildDailyAttendancePdfBlob({
            ...shared,
            reportType: reportType!,
            term: exportTerm,
            monthKey: exportMonthKey,
            days: dataResult.days || 0,
            schoolDays: dataResult.schoolDays || [],
            holidays: dataResult.holidays || [],
            weekendSchoolDays: dataResult.weekendSchoolDays || [],
            students: dataResult.students || [],
            attendance: reportType === 'attendance' ? (dataResult.attendance || {}) : undefined,
            activities: reportType !== 'attendance'
              ? (dataResult.activities?.[reportType!] || {})
              : undefined,
            signatures: sigResult.signaturesByMonth?.[exportMonth] || {},
            layout: monthlyLayout,
            fileName,
          })
          if (!pdf.blob) throw Error('สร้างไฟล์ PDF ไม่สำเร็จ')
          return {blob:pdf.blob,fileName:pdf.fileName}
        },
      })
      return
    }

    notify('error', 'โหมดนี้ยังไม่รองรับการบันทึก PDF ด้วย jsPDF')
  }

  function attendanceSummary(student: Student) {
    return summarizeDailyStatuses(activeDays, monthlyAttendanceValues[student.id], monthKey, attendanceAsOf)
  }

  function activityDoneCount(student: Student) {
    return activeDays.reduce((sum, day) => {
      const value = Number(monthlyActivityValues[student.id]?.[day] || 0)
      return sum + (isMeritMode ? value : value > 0 ? 1 : 0)
    }, 0)
  }

  function attendanceDisplayValue(studentId: string, day: number) {
    return dailyCellText(monthlyAttendanceValues[studentId]?.[day], dayDate(monthKey, day), attendanceAsOf)
  }

  function attendanceCellClass(studentId: string, day: number) {
    if (!isSchoolDay(day)) return 'is-empty'
    const saved = monthlyAttendanceValues[studentId]?.[day]
    if (isDailyBlank(saved)) return 'is-blank'
    const display = resolveDailyStatus(saved, dayDate(monthKey, day), attendanceAsOf)
    if (display === DAILY_BLANK) return 'is-empty'
    if (display === 'ม') return 'is-present'
    return `attendance-${saved}`
  }

  function renderMonthCell(student: Student, day: number) {
    const dateKey = dayDate(monthKey, day)
    const holiday = holidayMap[dateKey]
    const closedWeekend = isClosedWeekend(day)
    const openWeekend = isOpenWeekend(day)
    const schoolDay = isSchoolDay(day)
    const futureLocked = dateKey > attendanceAsOf && (mode === 'attendance' || isAttendanceDefaultMode)
    const disabled = !canEdit || !schoolDay || futureLocked || (hasMonthlyBulkTools && !attendanceToolbarConfirmIdle)
    const cellKey = `${student.id}-${day}`
    const cellClass = [
      'classroom-admin-month-cell',
      closedWeekend ? 'is-weekend' : '',
      openWeekend ? 'is-open-weekend' : '',
      holiday ? 'is-holiday' : '',
      savingCells[cellKey] ? 'is-saving' : '',
    ].filter(Boolean).join(' ')

    if (mode === 'attendance') {
      const saved = schoolDay ? monthlyAttendanceValues[student.id]?.[day] : undefined
      const cycleStatus = schoolDay ? resolveDailyStatus(saved) : null
      const shown = schoolDay ? attendanceDisplayValue(student.id, day) : ''
      return (
        <button
          type="button"
          className={`${cellClass} ${attendanceCellClass(student.id, day)}`}
          disabled={disabled}
          title={holiday || (futureLocked ? 'ยังไม่ถึงวันที่นี้' : cycleStatus ? DAILY_STATUS_LABELS[cycleStatus] : 'คลิกเพื่อบันทึก')}
          aria-label={`${studentName(student)} วันที่ ${day}: ${futureLocked && !shown ? 'ยังไม่ถึงวันที่นี้' : shown || 'ช่องว่าง'}`}
          onClick={() => {
            if (!schoolDay || !cycleStatus) return
            const next = toDailyDb(nextDailyDisplay(cycleStatus))
            void autoSaveAttendance(student.id, day, next)
          }}
        >
          {shown}
        </button>
      )
    }

    const value = monthlyActivityValues[student.id]?.[day] ?? 0
    if (activityType === 'saving' || activityType === 'merit') {
      return <StudentValueCell key={`${recordsRequestKey}:${student.id}:${day}`} kind={activityType} value={schoolDay?value:0} disabled={disabled} className={`${cellClass} classroom-admin-month-input classroom-admin-saving-input`} label={`${activityType==='merit'?'คะแนนความดี':'เงินออม'}วันที่ ${day} ของ ${studentName(student)}`} onSave={next=>autoSaveActivity(student.id,day,next)} onInvalid={message=>notify('error',message)}/>
    }
    return (
      <button
        type="button"
        className={`${cellClass} ${value ? 'is-present' : ''}`}
        disabled={disabled}
        title={holiday || (futureLocked ? 'ยังไม่ถึงวันที่นี้' : value ? 'ทำแล้ว' : 'ยังไม่ทำ')}
      onClick={() => autoSaveActivity(student.id, day, value ? 0 : 1)}
      >
      {schoolDay && value ? CLASSROOM_ADMIN_CHECK_MARK : ''}
      </button>
    )
  }

  function renderAttendanceCell(student: Student) {
    return (
      <select className="form-input classroom-admin-compact-input" value={attendanceValues[student.id] || 'ม'} disabled={!canEdit}
        onChange={e => setAttendanceValues(v => ({ ...v, [student.id]: e.target.value as AttendanceStatus }))}>
        {ATTENDANCE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    )
  }

  function renderActivityCell(student: Student) {
    if (activityType === 'saving' || activityType === 'merit') {
      return (
        <input
          className="form-input classroom-admin-compact-input classroom-admin-saving-input"
          type="text"
          inputMode="decimal"
          pattern="[0-9]*\.?[0-9]*"
          value={activityValues[student.id] ?? ''}
          disabled={!canEdit}
          onChange={e => {
            const raw = e.target.value.replace(/[^\d.]/g, '')
            setActivityValues(v => ({ ...v, [student.id]: raw === '' ? 0 : Number(raw) }))
          }}
        />
      )
    }
    return (
      <button
        type="button"
        disabled={!canEdit}
        onClick={() => setActivityValues(v => ({ ...v, [student.id]: v[student.id] ? 0 : 1 }))}
        className={activityValues[student.id] ? 'btn btn-primary classroom-admin-toggle' : 'btn btn-secondary classroom-admin-toggle'}
      >
        {activityValues[student.id] ? 'ทำแล้ว' : 'ไม่ทำ'}
      </button>
    )
  }

  function renderInput(student: Student) {
    if (mode === 'attendance') {
      return renderAttendanceCell(student)
    }
    if (mode === 'activity') {
      return renderActivityCell(student)
    }
    if (mode === 'weightHeight') {
      const row = weightRows[student.id] || { weight: '', height: '' }
      return (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 110px', gap: 8, alignItems: 'center' }}>
          <input
            className="form-input"
            type="text"
            inputMode="decimal"
            placeholder="กก."
            disabled={!canEdit}
            value={row.weight}
            onChange={e => {
              const weight = e.target.value.replace(/[^\d.]/g, '')
              setWeightRows(v => ({ ...v, [student.id]: { ...(v[student.id] || row), weight } }))
            }}
            onBlur={e => {
              const weight = e.target.value.replace(/[^\d.]/g, '')
              void autoSaveWeightStudent(student.id, { ...(weightRowsRef.current[student.id] || row), weight })
            }}
          />
          <input
            className="form-input"
            type="text"
            inputMode="decimal"
            placeholder="ซม."
            disabled={!canEdit}
            value={row.height}
            onChange={e => {
              const height = e.target.value.replace(/[^\d.]/g, '')
              setWeightRows(v => ({ ...v, [student.id]: { ...(v[student.id] || row), height } }))
            }}
            onBlur={e => {
              const height = e.target.value.replace(/[^\d.]/g, '')
              void autoSaveWeightStudent(student.id, { ...(weightRowsRef.current[student.id] || row), height })
            }}
          />
          <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{row.bmi ? `${row.bmi} · ${row.bmi_result || ''}` : '-'}</span>
        </div>
      )
    }
    const row = inspectionRows[student.id] || {}
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(70px, 1fr))', gap: 6 }}>
        {INSPECTION_FIELDS.map(field => (
          <select
            key={field.key}
            className="form-input"
            disabled={!canEdit}
            value={row[field.key] || 'ผ่าน'}
            title={field.label}
            onChange={e => {
              const next = {
                ...(inspectionRows[student.id] || {}),
                [field.key]: e.target.value,
              } as Record<InspectionField, string>
              setInspectionRows(v => ({ ...v, [student.id]: next }))
              void autoSaveHealthStudent(student.id, next)
            }}
          >
            <option value="ผ่าน">{field.label}: ผ่าน</option>
            <option value="ไม่ผ่าน">{field.label}: ไม่ผ่าน</option>
          </select>
        ))}
      </div>
    )
  }

  const sharedHtmlPreview = classroomId && yearId && students.length > 0 ? <ClassroomDocumentHtmlPreview key={`${classroomId}:${yearId}:${monthKey}:${month}:${mode}:${activityType}`} revision={String(previewRevision)} classroomId={classroomId} yearId={yearId} monthKey={isMonthlyMode ? monthKey : setMonthInKey(monthKey || currentMonthKey(), month)} term={boardTerm} report={mode === 'attendance' ? 'attendance' : mode === 'weightHeight' ? 'health' : mode === 'healthInspection' ? 'inspection' : activityType!} layouts={printLayouts} draft={{students,attendance:monthlyAttendanceValues,activities:activityType ? {[activityType]:monthlyActivityValues} : undefined,health:weightRows,inspection:inspectionRows}}/> : null

  if (loading && !printMode) return <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)' }}>กำลังโหลด...</div>
  if (contextError) return <div className="alert alert-error" role="alert"><p>{contextError}</p><button type="button" className="btn btn-secondary" onClick={() => window.location.reload()}>ลองใหม่</button></div>

  return (
    <ClassroomAdminPrintLayoutsProvider layouts={printLayouts}>
    <div data-ledger-view={isNumericMode?ledgerView:undefined} className={`page-stack classroom-admin-page${printMode ? ' classroom-admin-page--print' : ''}${mode === 'attendance' ? ' classroom-admin-page--attendance' : ''}`}>
      {!printMode && classrooms.length === 0 && <PersonalHomeroomPanel />}
      <AlertModal />
      {mode === 'attendance' && (
        <HomeroomDayDialog
          date={homeroomNoteDate}
          day={homeroomReportDays.find(day => day.date === homeroomNoteDate)}
          classroomId={classroomId}
          level={classrooms.find(room => room.id === classroomId)?.level || ''}
          room={classrooms.find(room => room.id === classroomId)?.room || 0}
          canEdit={canEdit}
          savedTopics={homeroomNoteDate ? homeroomNotes[homeroomNoteDate] || [] : []}
          onClose={() => setHomeroomNoteDate(null)}
          onSaved={(date, topics) => setHomeroomNotes(current => {
            const next = { ...current }
            if (topics.length) next[date] = topics
            else delete next[date]
            return next
          })}
        />
      )}
      <style>{CLASSROOM_ADMIN_PRINT_STYLES}</style>
      {!printMode && (
      <ClassroomAdminPrintLayoutTuner
        open={layoutTunerOpen}
        onClose={() => setLayoutTunerOpen(false)}
        activeSection={layoutTunerSection}
        onActiveSectionChange={setLayoutTunerSection}
        layouts={printLayouts}
        onChange={setPrintLayouts}
        onSave={() => {
          saveClassroomAdminPrintLayouts(printLayouts)
          setLayoutSaved(true)
          window.setTimeout(() => setLayoutSaved(false), 2000)
        }}
        saved={layoutSaved}
        previewHint="เลื่อนค่าทางขวาแล้วดูผลบนหน้ากระดาษทันที · ฟอนต์ TH Sarabun New"
        preview={
          students.length > 0
            ? sharedHtmlPreview
            : (
              <div className="ca-layout-live-preview__empty">
                เลือกห้องที่มีนักเรียนก่อน เพื่อดูพรีวิวเอกสาร
              </div>
            )
        }
      />
      )}
      {(printMode || printRenderRequested) && (
        <div className="attendance-print-only">
          {renderPrintableAttendanceDocument()}
        </div>
      )}

      {!printMode && printPreviewOpen && (
        <div className="print-preview-backdrop">
          <div className="print-preview-shell">
            <div className="print-preview-toolbar">
              <div>
                <strong>ตัวอย่างก่อนพิมพ์</strong>
                <span>A4 แนวนอน · ปรับขนาดก่อนพิมพ์/บันทึก PDF ได้</span>
              </div>
              <div className="print-preview-actions">
                <label>
                  ขนาด
                  <select value={printScale} onChange={e => setPrintScale(Number(e.target.value))}>
                    {[50, 60, 75, 90, 100, 110, 125].map(value => (
                      <option key={value} value={value}>{value}%</option>
                    ))}
                  </select>
                </label>
                <button type="button" className="btn btn-secondary" onClick={exportAttendanceExcel}>Excel</button>
                <button type="button" className="btn btn-secondary" onClick={exportAttendancePdf}>
                  บันทึก PDF
                </button>
                <button type="button" className="btn btn-primary" onClick={printCurrentPage}>พิมพ์</button>
                <button type="button" className="btn btn-secondary" onClick={() => setPrintPreviewOpen(false)}>ปิด</button>
              </div>
            </div>
            <div className="print-preview-stage">
              <div className="print-preview-scale" style={{ transform: `scale(${printScale / 100})` }}>
                {sharedHtmlPreview}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="classroom-admin-top-card classroom-admin-attendance-board">
        <div className="classroom-admin-board-main">
          <div className="classroom-admin-board-left">
            <div className="classroom-admin-segment-group" aria-label="เลือกภาคเรียนหรือปีการศึกษา">
              {mode === 'weightHeight' ? (
                years.map(y => (
                  <button
                    key={y.id}
                    type="button"
                    className={`classroom-admin-segment ${yearId === y.id ? 'is-active' : ''}`}
                    onClick={() => { setYearId(y.id); setClassroomId('') }}
                  >
                    {y.year_be}{y.is_active ? ' ปัจจุบัน' : ''}
                  </button>
                ))
              ) : (
                ATTENDANCE_TERMS.map(item => (
                  <button
                    key={item.value}
                    type="button"
                    className={`classroom-admin-segment ${boardTerm === item.value ? 'is-active' : ''}`}
                    onClick={() => {
                      setTerm(item.value)
                      if (isMonthlyMode) setMonthKey(setMonthInKey(monthKey, item.startMonth))
                      else setMonth(item.startMonth)
                    }}
                  >
                    {item.label}
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="classroom-admin-board-right">
            <div className={`classroom-admin-attendance-controls${(mode === 'weightHeight' || mode === 'healthInspection') ? ' classroom-admin-attendance-controls--standard' : ''}`}>
              <select className="form-input classroom-admin-class-select" value={classroomId} onChange={e => setClassroomId(e.target.value)}>
                <option value="">เลือกห้องเรียน</option>
                {filteredClassrooms.map(c => <option key={c.id} value={c.id}>{c.level}/{c.room} · {c.student_count} คน</option>)}
              </select>
              {(mode === 'weightHeight' || mode === 'healthInspection') && (
                <label className="classroom-admin-date-field">
                  <span>{mode === 'weightHeight' ? 'วันวัด' : 'วันตรวจ'}</span>
                  <input
                    className="form-input classroom-admin-class-select"
                    type="date"
                    value={date}
                    onChange={e => {
                      const nextDate = e.target.value
                      setDate(nextDate)
                      void autoSaveMeasuredDate(nextDate)
                    }}
                  />
                </label>
              )}
              <div className="classroom-admin-print-cluster">
                <button type="button" className="btn btn-secondary classroom-admin-board-button" onClick={exportAttendancePdf} disabled={!classroomId || tableLoading || students.length === 0}>
                  <span className="classroom-admin-btn-full">บันทึก PDF</span>
                  <span className="classroom-admin-btn-short">PDF</span>
                </button>
                <button type="button" className="btn classroom-admin-print-green classroom-admin-board-button" onClick={printCurrentPage} disabled={!classroomId || tableLoading || students.length === 0}>
                  <span className="classroom-admin-btn-full">พิมพ์หน้านี้</span>
                  <span className="classroom-admin-btn-short">พิมพ์</span>
                </button>
                {classroomId && (
                  <div className="classroom-admin-board-sign classroom-admin-board-sign--docked">
                    <DocumentSignaturePanel
                      onSignatureChange={() => setPreviewRevision(value => value + 1)}
                      variant="classroom_admin"
                      classroomId={classroomId}
                      reportTerm={boardTerm}
                      reportMonth={boardMonth}
                      disabled={!classroomId}
                      enabled={recordsLoaded}
                      compact
                    />
                  </div>
                )}
              </div>
              {layoutTunerEnabled && (
                <button
                  type="button"
                  className={`btn btn-secondary classroom-admin-board-button pp5-tuner-toggle${layoutTunerOpen ? ' active' : ''}`}
                  onClick={() => {
                    setLayoutTunerSection(printLayoutSection)
                    setLayoutTunerOpen(open => {
                      const next = !open
                      if (next) void waitForReportFonts()
                      return next
                    })
                  }}
                >
                  {layoutTunerOpen ? 'ปิดปรับ layout' : 'ปรับ layout'}
                </button>
              )}
            </div>
          </div>

          <div className="classroom-admin-month-tabs" aria-label="เลือกเดือน">
            <span className="classroom-admin-month-tabs-label">เดือน</span>
            {boardMonthTabs.map(monthValue => (
              <button
                key={monthValue}
                type="button"
                data-month-tab={monthValue}
                className={`classroom-admin-month-tab ${boardMonth === monthValue ? 'is-active' : ''}`}
                onClick={() => {
                  if (isMonthlyMode) setMonthKey(setMonthInKey(monthKey, monthValue))
                  else setMonth(monthValue)
                }}
              >
                {MONTH_SHORT_LABELS[monthValue]}
              </button>
            ))}
          </div>
        </div>

        <div className="classroom-admin-board-intro">
          <div className="classroom-admin-board-intro-text">
            <strong className="classroom-admin-board-title">{title}</strong>
            <span className="classroom-admin-board-desc">{description}</span>
          </div>
          <div className="classroom-admin-board-flags">
            {!canEdit && <span className="badge badge-gray">ดูอย่างเดียว</span>}
            {isAttendanceDefaultMode && <span className="badge badge-warning">อ้างอิงจากมาเรียนถึงวันนี้ · วันล่วงหน้ายังไม่บันทึก</span>}
            {tableLoading && <span className="badge badge-gray">กำลังโหลดตาราง...</span>}
          </div>
        </div>
      </div>

      {isNumericMode&&!printMode&&<div className="student-ledger-tabs" role="tablist" aria-label={isMeritMode?'มุมมองคะแนนความดี':'มุมมองเงินออม'}>{(['daily','summary'] as const).map(view=><button key={view} type="button" role="tab" aria-selected={ledgerView===view} disabled={ledgerWaiting||isPending||!classroomId||!yearId} onClick={async()=>{setLedgerWaiting(true);await Promise.allSettled([...pendingValueSaves.current]);setLedgerView(view);setLedgerWaiting(false)}}>{view==='daily'?'บันทึกรายวัน':isMeritMode?'สรุปคะแนนความดี':'สรุปเงินออม'}</button>)}</div>}
      {isNumericMode && !printMode && (Object.keys(savingCells).length > 0 || ledgerWaiting || ledgerSavedFlash) && (
        <div className={`ledger-save-rail${Object.keys(savingCells).length > 0 || ledgerWaiting ? ' is-busy' : ' is-saved'}`} role="status" aria-live="polite">
          <span className="ledger-save-rail__label">{Object.keys(savingCells).length > 0 || ledgerWaiting ? (isMeritMode ? 'กำลังบันทึกคะแนน' : 'กำลังบันทึก') : (isMeritMode ? 'บันทึกคะแนนแล้ว' : 'บันทึกแล้ว')}</span>
          <span className="ledger-save-rail__track" aria-hidden="true"><span className="ledger-save-rail__light" /></span>
        </div>
      )}
      {isNumericMode&&ledgerView==='summary'&&!printMode ? <StudentValueSummary key={`${classroomId}:${yearId}:${activityType}`} kind={activityType as 'saving'|'merit'} classroomId={classroomId} yearId={yearId} yearBe={years.find(year=>year.id===yearId)?.year_be||0} monthKey={monthKey} classLabel={currentClassLabel(classrooms,classroomId)} schoolName={schoolName}/> : <>
      {isSavingMode && savingStats && !tableLoading && students.length > 0 && (
        <div className="control-card saving-summary-grid">
          <div className="saving-summary-teacher">
            <label className="form-label">ครูออมช่วย</label>
            <select
              className="form-input classroom-admin-compact-input"
              value={savingTeacherPercent}
              onChange={e => setSavingTeacherPercent(Number(e.target.value))}
              disabled={!classroomId || students.length === 0}
            >
              {[0, 5, 10, 15, 20, 25, 30, 50, 100].map(percent => (
                <option key={percent} value={percent}>{percent}%</option>
              ))}
            </select>
          </div>
          <div className="saving-summary-card">
            <span>ออมแล้ว</span>
            <strong>{savingStats.saverCount}/{students.length}</strong>
          </div>
          <div className="saving-summary-card">
            <span>นักเรียน</span>
            <strong>{savingStats.roomTotal.toLocaleString('th-TH')}</strong>
          </div>
          <div className="saving-summary-card">
            <span>ครูช่วย</span>
            <strong>{savingStats.teacherTotal.toLocaleString('th-TH')}</strong>
          </div>
          <div className="saving-summary-card is-strong">
            <span>สุทธิ</span>
            <strong>{savingStats.netTotal.toLocaleString('th-TH')}</strong>
          </div>
        </div>
      )}

      <div className="classroom-admin-print-header">
        <div>
          <div className="classroom-admin-print-kicker">ระบบ ปพ.5 ออนไลน์</div>
          <h1>{documentTitle}</h1>
          <p>
            ห้อง {currentClassLabel(classrooms, classroomId)}
            {isMonthlyMode ? ` · เดือน${thaiMonthTitle(monthKey, years, yearId)}` : ''}
            {students.length > 0 ? ` · นักเรียน ${students.length} คน` : ''}
          </p>
        </div>
        <div className="classroom-admin-print-meta">
          {mode === 'attendance' ? 'มา / ป่วย / ลา / ขาด' : activityLabel || title}
        </div>
      </div>

      <div className="data-card class-subjects-table-card classroom-admin-table-card">
        {!classroomId ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)' }}>เลือกห้องเรียนเพื่อเริ่มบันทึก</div>
        ) : tableLoading ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)' }}>กำลังโหลดตาราง...</div>
        ) : students.length === 0 ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)' }}>ยังไม่มีนักเรียนในห้องนี้</div>
        ) : mode === 'weightHeight' ? (
          <div className="classroom-admin-month-table-wrap">
          <table className="thai-table class-subjects-table classroom-admin-table classroom-admin-weight-table" style={nameColVars}>
            <colgroup>
              <col style={{ width: 40 }} />
              <col className="name-col-sized" style={{ width: nameWidth }} />
              <col style={{ width: 88 }} />
              <col style={{ width: 88 }} />
              <col style={{ width: 110 }} />
            </colgroup>
            <thead>
              <tr>
                <th style={{ textAlign: 'center' }}>#</th>
                <th className="name-col-sized">นักเรียน<NameColumnHandle width={nameWidth} onResize={setNameWidth} /></th>
                <th>น้ำหนัก</th>
                <th>ส่วนสูง</th>
                <th>BMI</th>
              </tr>
            </thead>
            <tbody>
              {students.map(student => {
                const row = weightRows[student.id] || { weight: '', height: '' }
                const w = Number(row.weight)
                const h = Number(row.height)
                const liveBmi = w > 0 && h > 0 ? Number((w / ((h / 100) ** 2)).toFixed(2)) : null
                const liveResult = liveBmi == null ? null : liveBmi < 18.5 ? 'ผอม' : liveBmi < 23 ? 'สมส่วน' : liveBmi < 25 ? 'ท้วม' : 'อ้วน'
                const bmiText = liveBmi != null
                  ? `${liveBmi} · ${liveResult}`
                  : (row.bmi ? `${row.bmi} · ${row.bmi_result || '-'}` : '-')
                return (
                  <tr key={student.id}>
                    <td style={{ textAlign: 'center', color: 'var(--text-3)' }}>{student.student_number}</td>
                    <td className="classroom-admin-student-cell name-col-sized">{studentName(student)}</td>
                    <td>
                      <input
                        className="form-input classroom-admin-compact-input classroom-admin-saving-input"
                        type="text"
                        inputMode="decimal"
                        placeholder="0.00"
                        disabled={!canEdit}
                        value={row.weight}
                        onChange={e => {
                          const weight = e.target.value.replace(/[^\d.]/g, '')
                          setWeightRows(v => ({ ...v, [student.id]: { ...(v[student.id] || row), weight } }))
                        }}
                        onBlur={e => {
                          const weight = e.target.value.replace(/[^\d.]/g, '')
                          void autoSaveWeightStudent(student.id, { ...(weightRowsRef.current[student.id] || row), weight })
                        }}
                      />
                    </td>
                    <td>
                      <input
                        className="form-input classroom-admin-compact-input classroom-admin-saving-input"
                        type="text"
                        inputMode="decimal"
                        placeholder="0.00"
                        disabled={!canEdit}
                        value={row.height}
                        onChange={e => {
                          const height = e.target.value.replace(/[^\d.]/g, '')
                          setWeightRows(v => ({ ...v, [student.id]: { ...(v[student.id] || row), height } }))
                        }}
                        onBlur={e => {
                          const height = e.target.value.replace(/[^\d.]/g, '')
                          void autoSaveWeightStudent(student.id, { ...(weightRowsRef.current[student.id] || row), height })
                        }}
                      />
                    </td>
                    <td style={{ color: 'var(--text-2)' }}>{bmiText}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          </div>
        ) : mode === 'healthInspection' ? (
          <div className="classroom-admin-month-table-wrap">
          <table className="thai-table class-subjects-table classroom-admin-table classroom-admin-health-table" style={nameColVars}>
            <colgroup>
              <col style={{ width: 40 }} />
              <col className="name-col-sized" style={{ width: nameWidth }} />
              {INSPECTION_FIELDS.map(field => (
                <col key={field.key} style={{ width: 72 }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th style={{ textAlign: 'center' }}>#</th>
                <th className="name-col-sized">นักเรียน<NameColumnHandle width={nameWidth} onResize={setNameWidth} /></th>
                {INSPECTION_FIELDS.map(field => <th key={field.key}>{field.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {students.map(student => {
                const row = inspectionRows[student.id] || {}
                return (
                  <tr key={student.id}>
                    <td style={{ textAlign: 'center', color: 'var(--text-3)' }}>{student.student_number}</td>
                    <td className="classroom-admin-student-cell name-col-sized">{studentName(student)}</td>
                    {INSPECTION_FIELDS.map(field => {
                      const value = row[field.key] || 'ผ่าน'
                      const passed = value === 'ผ่าน'
                      return (
                        <td key={field.key}>
                          <button
                            type="button"
                            className={`classroom-admin-health-toggle${passed ? ' is-pass' : ' is-fail'}`}
                            disabled={!canEdit}
                            onClick={() => {
                              const next = {
                                ...(inspectionRows[student.id] || {}),
                                [field.key]: passed ? 'ไม่ผ่าน' : 'ผ่าน',
                              } as Record<InspectionField, string>
                              setInspectionRows(v => ({ ...v, [student.id]: next }))
                              void autoSaveHealthStudent(student.id, next)
                            }}
                          >
                            {passed ? 'ผ่าน' : 'ไม่ผ่าน'}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
          </div>
        ) : mode === 'attendance' || mode === 'activity' ? (
          <>
          {hasMonthlyBulkTools && (
            <div className="classroom-admin-attendance-toolbar">
              <span className="classroom-admin-attendance-toolbar-note">
                {mode === 'attendance'
                  ? 'แสดงมา (✓) อัตโนมัติถึงวันนี้ · วันล่วงหน้าเว้นว่าง · คลิกวน ✓ → ล → ป → ข → ช่องว่าง'
                  : isAttendanceDefaultMode
                    ? `แสดง ${CLASSROOM_ADMIN_CHECK_MARK} ตามมาเรียนถึงวันนี้ · วันล่วงหน้าเว้นว่าง · คลิกเพื่อแก้รายช่อง`
                    : `ช่องว่าง = ยังไม่ทำ · คลิกเพื่อสลับ ${CLASSROOM_ADMIN_CHECK_MARK}`}
              </span>
              {canEdit ? (
              <div className="classroom-admin-attendance-toolbar-actions">
                <button
                  type="button"
                  className={`btn btn-secondary classroom-admin-fill-all-btn ${attendancePendingAction === 'fill' && attendanceConfirmPhase === 'armed' ? 'is-armed' : ''}`}
                  disabled={
                    attendanceBulkFilling || attendanceClearingAll || isPending
                    || (attendanceConfirmPhase !== 'idle' && attendancePendingAction !== 'fill')
                    || (attendancePendingAction === 'fill' && attendanceConfirmPhase === 'countdown')
                  }
                  onClick={handleMonthlyFillAllClick}
                >
                  {monthlyFillAllButtonLabel()}
                </button>
                <button
                  type="button"
                  className={`btn classroom-admin-delete-all-btn ${attendancePendingAction === 'delete' && attendanceConfirmPhase === 'armed' ? 'is-armed' : ''}`}
                  disabled={
                    attendanceBulkFilling || attendanceClearingAll || isPending
                    || (attendanceConfirmPhase !== 'idle' && attendancePendingAction !== 'delete')
                    || (attendancePendingAction === 'delete' && attendanceConfirmPhase === 'countdown')
                  }
                  onClick={handleMonthlyDeleteAllClick}
                >
                  {monthlyDeleteAllButtonLabel()}
                </button>
              </div>
              ) : null}
            </div>
          )}
          <div className="classroom-admin-month-table-wrap">
          <table
            className={`thai-table classroom-admin-month-table${isNumericMode ? ' classroom-admin-saving-table' : ''}${mode === 'attendance' ? ' classroom-admin-attendance-table' : ''}`}
            style={{ ...nameColVars, ...(mode === 'attendance' ? { '--attendance-day-count': days.length, '--roster-name-width': `${nameWidth}px` } : {}) } as CSSProperties}
          >
            <colgroup>
              <col style={{ width: 40 }} />
              <col className="name-col-sized" style={{ width: nameWidth }} />
              {days.map(day => <col key={day} style={{ width: savingDayColWidth }} />)}
              {hasActivitySummary && <col style={{ width: 64 }} />}
              {isSavingMode && (
                <>
                  <col style={{ width: 80 }} />
                  <col style={{ width: 80 }} />
                  <col style={{ width: 80 }} />
                  <col style={{ width: 64 }} />
                </>
              )}
              {mode === 'attendance' && (
                <>
                  <col style={{ width: 46 }} />
                  <col style={{ width: 46 }} />
                  <col style={{ width: 46 }} />
                  <col style={{ width: 46 }} />
                </>
              )}
            </colgroup>
            <thead>
              <tr>
                <th rowSpan={monthlyHeaderRowSpan} style={{ textAlign: 'center' }}>เลขที่</th>
                <th rowSpan={monthlyHeaderRowSpan} className="name-col-sized">ชื่อ-นามสกุล<NameColumnHandle width={nameWidth} onResize={setNameWidth} /></th>
                <th colSpan={days.length} className="classroom-admin-month-title">
                  เดือน{thaiMonthTitle(monthKey, years, yearId)}
                </th>
                {mode === 'attendance' && (
                  <th colSpan={4} className="classroom-admin-month-title classroom-admin-summary-head">
                    สรุป
                  </th>
                )}
                {hasActivitySummary && (
                  <th rowSpan={monthlyHeaderRowSpan} className="classroom-admin-month-title classroom-admin-summary-head">
                    {isMeritMode?'รวมคะแนน':'สรุปผล'}
                  </th>
                )}
                {isSavingMode && (
                  <th colSpan={4} className="classroom-admin-month-title classroom-admin-summary-head">
                    สรุปเงินออม
                  </th>
                )}
              </tr>
              <tr>
                {days.map(day => {
                  const dateKey = dayDate(monthKey, day)
                  const holiday = holidayMap[dateKey]
                  const closedWeekend = isClosedWeekend(day)
                  const openWeekend = isOpenWeekend(day)
                  return (
                    <th
                      key={day}
                      className={[
                        'classroom-admin-day-head',
                        closedWeekend ? 'is-weekend' : '',
                        openWeekend ? 'is-open-weekend' : '',
                        holiday ? 'is-holiday' : '',
                      ].filter(Boolean).join(' ')}
                      title={holiday ? holidayColumnLabel(day, holiday) : undefined}
                    >
                      {day}
                    </th>
                  )
                })}
                {mode === 'attendance' && (
                  <>
                    <th rowSpan={4} className="classroom-admin-summary-head">มา</th>
                    <th rowSpan={4} className="classroom-admin-summary-head">ป่วย</th>
                    <th rowSpan={4} className="classroom-admin-summary-head">ลา</th>
                    <th rowSpan={4} className="classroom-admin-summary-head">ขาด</th>
                  </>
                )}
                {isSavingMode && (
                  <>
                    <th rowSpan={2} className="classroom-admin-summary-head">รวม</th>
                    <th rowSpan={2} className="classroom-admin-summary-head">ครูช่วย</th>
                    <th rowSpan={2} className="classroom-admin-summary-head">สุทธิ</th>
                    <th rowSpan={2} className="classroom-admin-summary-head">อันดับ</th>
                  </>
                )}
              </tr>
              <tr>
                {days.map(day => {
                  const dateKey = dayDate(monthKey, day)
                  const holiday = holidayMap[dateKey]
                  const closedWeekend = isClosedWeekend(day)
                  const openWeekend = isOpenWeekend(day)
                  return (
                    <th
                      key={`weekday-${day}`}
                      className={[
                        'classroom-admin-weekday-head',
                        closedWeekend ? 'is-weekend' : '',
                        openWeekend ? 'is-open-weekend' : '',
                        holiday ? 'is-holiday' : '',
                      ].filter(Boolean).join(' ')}
                      title={holiday ? holidayColumnLabel(day, holiday) : undefined}
                    >
                      {weekdayLabel(monthKey, day)}
                    </th>
                  )
                })}
              </tr>
              {mode === 'attendance' && (
                <tr className="homeroom-note-row">
                  {days.map(day => {
                    const dateKey = dayDate(monthKey, day)
                    const holiday = holidayMap[dateKey]
                    const closedWeekend = isClosedWeekend(day)
                    const openWeekend = isOpenWeekend(day)
                    const schoolDay = isSchoolDay(day)
                    const savedTopics = homeroomNotes[dateKey] || []
                    return (
                      <th
                        key={`note-${day}`}
                        className={[
                          'homeroom-note-head',
                          closedWeekend ? 'is-weekend' : '',
                          openWeekend ? 'is-open-weekend' : '',
                          holiday ? 'is-holiday' : '',
                        ].filter(Boolean).join(' ')}
                      >
                        {schoolDay && (canEdit || savedTopics.length > 0) ? (
                          <button
                            type="button"
                            className={`homeroom-note-btn${savedTopics.length ? ' is-saved' : ''}`}
                            disabled={!classroomId || tableLoading}
                            title={savedTopics.join(' · ') || 'บันทึกเรื่องที่อบรมวันนี้'}
                            onClick={() => setHomeroomNoteDate(dateKey)}
                          >
                            <span>{savedTopics.length ? 'แก้' : 'บันทึก'}</span>
                            <span>เรื่อง</span>
                          </button>
                        ) : null}
                      </th>
                    )
                  })}
                </tr>
              )}
              {hasMonthlyBulkTools && (
                <tr>
                  {days.map(day => {
                    const dateKey = dayDate(monthKey, day)
                    const holiday = holidayMap[dateKey]
                    const closedWeekend = isClosedWeekend(day)
                    const openWeekend = isOpenWeekend(day)
                    const schoolDay = isSchoolDay(day)
                    const dayBusy = Boolean(attendanceFillingDays[day])
                    const dayClearing = dayColumnClearing(day)
                    return (
                      <th
                        key={`all-${day}`}
                        className={[
                          'classroom-admin-day-all-head',
                          closedWeekend ? 'is-weekend' : '',
                          openWeekend ? 'is-open-weekend' : '',
                          holiday ? 'is-holiday' : '',
                        ].filter(Boolean).join(' ')}
                        title={holiday ? holidayColumnLabel(day, holiday) : undefined}
                      >
                        {canEdit && schoolDay ? (
                          <button
                            type="button"
                            className={`classroom-admin-day-all-btn ${dayClearing ? 'is-clear' : ''}`}
                            disabled={
                              ((mode === 'attendance' || isAttendanceDefaultMode) && dateKey > attendanceAsOf)
                              || dayBusy
                              || attendanceBulkFilling
                              || attendanceClearingAll
                              || !attendanceToolbarConfirmIdle
                            }
                            onClick={() => void toggleMonthlyDayPresent(day)}
                          >
                            {attendanceDayAllLabel(dayBusy, dayClearing)}
                          </button>
                        ) : null}
                      </th>
                    )
                  })}
                </tr>
              )}
            </thead>
            <tbody>
              {interactiveBodyRows.map((row, bodyRowIndex) => {
                const summary = mode === 'attendance' ? attendanceSummary(row.student) : null
                const routineCount = hasActivitySummary ? activityDoneCount(row.student) : null
                const savingRow = savingStats?.rows.get(row.student.id)
                return (
                  <tr key={row.student.id}>
                    <td style={{ textAlign: 'center', color: 'var(--text-3)' }}>{row.student.student_number}</td>
                    <td className={`classroom-admin-student-cell name-col-sized${mode === 'attendance' ? ' attendance-roster-name' : ''}`} title={studentName(row.student)}>
                      {mode === 'attendance' ? <><span className="attendance-roster-given">{(row.student.prefix || '').trim()}{row.student.first_name}</span><span className="attendance-roster-family"> {row.student.last_name}</span></> : studentName(row.student)}
                    </td>
                    {renderMonthlyDayCells(bodyRowIndex, row.student)}
                    {summary && (
                      <>
                        <td className="classroom-admin-summary-cell">{summary['ม']}</td>
                        <td className="classroom-admin-summary-cell">{summary['ป']}</td>
                        <td className="classroom-admin-summary-cell">{summary['ล']}</td>
                        <td className="classroom-admin-summary-cell">{summary['ข']}</td>
                      </>
                    )}
                    {routineCount !== null && (
                      <td className="classroom-admin-summary-cell">{routineCount || ''}</td>
                    )}
                    {isSavingMode && (
                      <>
                        <td className="classroom-admin-summary-cell saving-money-cell">{savingRow?.total ? savingRow.total.toLocaleString('th-TH') : ''}</td>
                        <td className="classroom-admin-summary-cell saving-money-cell">{savingRow?.teacherSupport ? savingRow.teacherSupport.toLocaleString('th-TH') : ''}</td>
                        <td className="classroom-admin-summary-cell saving-money-cell is-net">{savingRow?.netTotal ? savingRow.netTotal.toLocaleString('th-TH') : ''}</td>
                        <td className="classroom-admin-summary-cell saving-rank-cell">{savingRow?.rank ? `#${savingRow.rank}` : '-'}</td>
                      </>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
          </div>
          </>
        ) : (
          <table className="thai-table class-subjects-table classroom-admin-table" style={nameColVars}>
            <colgroup>
              <col style={{ width: 54 }} />
              <col className="name-col-sized" style={{ width: nameWidth }} />
              <col style={{ width: 150 }} />
            </colgroup>
            <thead>
              <tr>
                <th style={{ textAlign: 'center' }}>#</th>
                <th className="name-col-sized">นักเรียน<NameColumnHandle width={nameWidth} onResize={setNameWidth} /></th>
                <th>{activityLabel || title}</th>
              </tr>
            </thead>
            <tbody>
              {students.map(student => (
                <tr key={student.id}>
                  <td style={{ textAlign: 'center', color: 'var(--text-3)' }}>{student.student_number}</td>
                  <td className="classroom-admin-student-cell name-col-sized">{studentName(student)}</td>
                  <td>{renderInput(student)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {mode === 'attendance' && (
        <div className="classroom-admin-print-signatures">
          <div className="classroom-admin-signature-box">
            <div className="classroom-admin-signature-line">ลงชื่อ ...........................................</div>
            <div className="classroom-admin-signature-name">( {homeroomTeacherName || 'ยังไม่กำหนด'} )</div>
            <div className="classroom-admin-signature-role">ครูประจำชั้น</div>
          </div>
          <div className="classroom-admin-signature-box">
            <div className="classroom-admin-signature-line">ลงชื่อ ...........................................</div>
            <div className="classroom-admin-signature-name">( {directorSignName} )</div>
            {directorSignPosition && <div className="classroom-admin-signature-role">{directorSignPosition}</div>}
            <div className="classroom-admin-signature-role">{directorSignSchool}</div>
          </div>
        </div>
      )}

      {students.length > 0 && !tableLoading && (
        <div className="classroom-admin-page-legend">
          {mode === 'attendance' && (
            <>
              <span className="legend-pill legend-green">ม มาอัตโนมัติถึงวันนี้</span>
              <span className="legend-pill legend-gray">วันล่วงหน้า = ยังไม่แสดงมา</span>
              <span className="legend-pill legend-blue">ล ลา</span>
              <span className="legend-pill legend-amber">ป ป่วย</span>
              <span className="legend-pill legend-red">ข ขาด</span>
              <span className="legend-pill legend-gray">ช่องว่าง = เก็บแล้ว ไม่นับมา</span>
              <span className="legend-pill legend-gray">เทา = เสาร์/อาทิตย์</span>
              <span className="legend-pill legend-sky">ฟ้า = เปิดสอนพิเศษ</span>
            </>
          )}
          {mode === 'activity' && !isNumericMode && (
            <>
              <span className="legend-pill legend-green">{CLASSROOM_ADMIN_CHECK_MARK} ทำแล้ว</span>
              <span className="legend-pill legend-red">ว่าง = ยังไม่ทำ</span>
              {isAttendanceDefaultMode && <span className="legend-pill legend-amber">อ้างอิงจากมาเรียนถึงวันนี้ · วันล่วงหน้ายังไม่บันทึก</span>}
              <span className="legend-pill legend-gray">วันหยุดจะไม่รับบันทึก</span>
            </>
          )}
          {isNumericMode && (
            <>
              <span className="legend-pill legend-green">{isMeritMode?'กรอกคะแนนเต็มในช่องวันที่':'กรอกจำนวนเงินในช่องวันที่'}</span>
              <span className="legend-pill legend-amber">ออกจากช่องแล้วบันทึกอัตโนมัติ</span>
            </>
          )}
          {mode === 'weightHeight' && (
            <>
              <span className="legend-pill legend-green">BMI คำนวณหลังบันทึก</span>
              <span className="legend-pill legend-blue">ใช้ปุ่มพิมพ์หน้านี้เพื่อพิมพ์รายเดือน</span>
            </>
          )}
          {mode === 'healthInspection' && (
            <>
              <span className="legend-pill legend-green">ผ่าน</span>
              <span className="legend-pill legend-red">ไม่ผ่าน</span>
              <span className="legend-pill legend-blue">พิมพ์รายเดือนพร้อมรายการตรวจ</span>
            </>
          )}
        </div>
      )}

      {students.length > 0 && !tableLoading && (
        <div className="teacher-assignment-actions classroom-admin-table-actions">
          <div style={{ fontSize: 13, color: 'var(--text-3)' }}>
            {canEdit ? 'แก้ไขในตารางแล้วระบบบันทึกให้อัตโนมัติ' : 'บัญชีนี้ดูข้อมูลได้อย่างเดียว'}
          </div>
        </div>
      )}
    </>}
    </div>
    </ClassroomAdminPrintLayoutsProvider>
  )
}
