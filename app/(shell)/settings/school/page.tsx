'use client'
import Image from 'next/image'
import Link from 'next/link'
import './onboarding-modern.css'
import { useState, useEffect, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import LoadingButton from '@/components/LoadingButton'
import { type StaffOption } from '@/components/StaffPicker'
import SchoolLeadersPanel from '@/components/settings/SchoolLeadersPanel'
import { ACADEMIC_BANDS, type AcademicBandFields } from '@/lib/academic-bands'
import { fetchMySchool, saveSchool, searchSchools, setMySchool, createMySchool, updateSchoolActingDirector, fetchSubjectGroupHeads, saveSubjectGroupHeads, fetchSchoolStaff, saveSchoolLeaders } from '../actions'
import { loadSchoolSettings } from '@/lib/school-settings-boot'
import GoogleDriveIntegrationPanel from '@/components/settings/GoogleDriveIntegrationPanel'
import DmcImportTool, { type DmcImportAction } from '@/components/settings/DmcImportTool'
import ClassroomManager from '@/components/settings/ClassroomManager'
import { useAppAlert } from '@/lib/use-app-alert'
import { SUBJECT_GROUPS } from '@/lib/subject-groups'
import { downscaleImageFile } from '@/lib/downscale-image-url'

type School = {
  id: string; name: string; department: string; area_office: string
  district: string; province: string; address: string; phone: string
  document_prefix: string; director_name: string; vice_director_name: string
  acting_director: string; acting_director_position: string
  director_user_id?: string | null
  vice_director_user_id?: string | null
  acting_director_user_id?: string | null
  academic_head_user_id?: string | null
  measurement_head_user_id?: string | null
  academic_head_name: string; measurement_head_name: string
  logo_url: string; stamp_url: string
  google_drive_folder_id?: string | null
  code: string; program_name: string; created_by: string
  membership_kind?: string | null
}

type SchoolSettingsTab = 'general' | 'leaders' | 'login' | 'branding' | 'integrations'
type UploadState = { uploading: boolean; url: string | null; error: string | null }

const SCHOOL_SETTING_TABS: { key: SchoolSettingsTab; label: string; icon: string }[] = [
  { key: 'general', label: 'ข้อมูลทั่วไป', icon: 'M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z M9 22V12h6v10' },
  { key: 'leaders', label: 'ผู้บริหาร', icon: 'M12 12a4 4 0 100-8 4 4 0 000 8z M4 22a8 8 0 0116 0' },
  { key: 'login', label: 'ลิงก์เข้าโรงเรียน', icon: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' },
  { key: 'branding', label: 'โลโก้และตรา', icon: 'M3 5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5z M8.5 8.5h.01 M21 15l-5-5L5 21' },
  { key: 'integrations', label: 'Google Drive', icon: 'M4 4h16v16H4z M8 8h8v8H8z' },
]
const schoolSettingTabs = Array.isArray(SCHOOL_SETTING_TABS) ? SCHOOL_SETTING_TABS : []

// ── ขั้นตอน onboarding (wizard เต็มจอสำหรับผู้ใช้ใหม่) ──
const ONBOARDING_STEPS: { key: string; label: string; title: string; desc: string; icon: string }[] = [
  { key: 'school', label: 'กรอกโรงเรียน', title: 'กรอกข้อมูลโรงเรียน', desc: 'พิมพ์ชื่อโรงเรียนและพื้นที่ด้วยตัวเอง', icon: 'M3 21h18 M5 21V7l7-4 7 4v14 M9 21v-6h6v6' },
  { key: 'general', label: 'ข้อมูลทั่วไป', title: 'ข้อมูลทั่วไป', desc: 'ข้อมูลที่ใช้บนเอกสารราชการและรายงานของโรงเรียน', icon: 'M4 4h16v16H4z M8 8h8 M8 12h8 M8 16h5' },
  { key: 'leaders', label: 'ผู้บริหาร/ผู้รับผิดชอบ', title: 'ผู้บริหารและผู้รับผิดชอบ', desc: 'ชื่อที่ใช้ลงนามในเอกสารและรายงานสรุป', icon: 'M12 12a4 4 0 100-8 4 4 0 000 8z M4 22a8 8 0 0116 0' },
  { key: 'login', label: 'ลิงก์เข้าโรงเรียน', title: 'ตั้งลิงก์เข้าสู่ระบบโรงเรียน', desc: 'ตั้ง URL โรงเรียนสำหรับลิงก์เข้าระบบของครูและบุคลากร', icon: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' },
  { key: 'branding', label: 'โลโก้และตรา', title: 'โลโก้และตราโรงเรียน', desc: 'อัปโหลดโลโก้และตราสำหรับพิมพ์ ปพ.5, ปพ.6 และรายงาน', icon: 'M3 5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5z M8.5 8.5h.01 M21 15l-5-5L5 21' },
  { key: 'classrooms', label: 'ชั้นเรียน', title: 'ชั้นเรียน', desc: 'ตั้งปีการศึกษาและชั้นที่เปิดสอนในจอเดียว (ทำภายหลังได้)', icon: 'M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z' },
  { key: 'import', label: 'นำเข้านักเรียน', title: 'นำเข้ารายชื่อนักเรียน', desc: 'นำเข้ารายชื่อนักเรียนจากไฟล์ DMC (ทำภายหลังได้)', icon: 'M17 8l-5-5-5 5 M12 3v12 M5 21h14' },
  { key: 'drive', label: 'เชื่อมต่อ Google Drive', title: 'เชื่อมต่อ Google Drive', desc: 'สำรองและจัดเก็บไฟล์รายงานอัตโนมัติ (ไม่บังคับ)', icon: 'M4 4h16v16H4z M8 8h8v8H8z' },
  { key: 'summary', label: 'สรุป', title: 'พร้อมใช้งานแล้ว', desc: 'ตรวจสรุปการตั้งค่า และส่งลิงก์เข้าสู่ระบบให้ครูในโรงเรียน', icon: 'M9 11l3 3L22 4 M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11' },
]

function ImageUploadBox({ label, value, type, schoolId, onUploaded }: {
  label: string; value: string | null; type: 'logo' | 'stamp'
  schoolId: string; onUploaded: (url: string) => void
}) {
  const [state, setState] = useState<UploadState>({ uploading: false, url: value, error: null })
  const inputRef = useRef<HTMLInputElement>(null)

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setState(s => ({ ...s, error: 'รองรับเฉพาะ PNG, JPG, WEBP' }))
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setState(s => ({ ...s, error: 'ไฟล์ต้องไม่เกิน 2 MB' }))
      return
    }
    setState(s => ({ ...s, uploading: true, error: null }))
    const resized = await downscaleImageFile(file, 512)
    const uploadName = resized === file ? file.name : file.name.replace(/\.[^./\\]+$/, '') + '.png'
    const fd = new FormData()
    fd.append('file', resized, uploadName)
    fd.append('type', type)
    fd.append('school_id', schoolId)
    const res = await fetch('/api/upload/school-file', { method: 'POST', body: fd })
    const json = await res.json()
    if (!res.ok) {
      setState(s => ({ ...s, uploading: false, error: json.error }))
    } else {
      setState({ uploading: false, url: json.url, error: null })
      onUploaded(json.url)
    }
  }

  return (
    <div className="wizard-upload">
      <label className="form-label">{label}</label>
      <div className="wizard-upload__row">
        <button
          type="button"
          className="wizard-upload__preview"
          onClick={() => inputRef.current?.click()}
          aria-label={`${state.url ? 'เปลี่ยน' : 'เลือก'}${label}`}
        >
          {state.url ? (
            <Image src={state.url} alt={label} width={96} height={96} unoptimized style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          ) : (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--text-3)" strokeWidth="1.5" strokeLinecap="round">
              <rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/>
              <path d="M21 15l-5-5L5 21"/>
            </svg>
          )}
        </button>
        <div className="wizard-upload__actions">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={state.uploading}
            className="btn btn-secondary"
          >
            {state.uploading ? 'กำลังอัพโหลด...' : state.url ? 'เปลี่ยนรูป' : 'เลือกรูป'}
          </button>
          <p className="wizard-upload__hint">PNG, JPG, WEBP ≤ 2 MB</p>
          {state.error && <p className="wizard-upload__error">{state.error}</p>}
        </div>
      </div>
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={handleFile} />
    </div>
  )
}

function SchoolTabIcon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  )
}

export default function SchoolSettingsPage() {
  const [school, setSchool] = useState<Partial<School> & AcademicBandFields>({})
  const [loading, setLoading] = useState(true)
  const [loadError,setLoadError] = useState<string|null>(null)
  const [reloadToken,setReloadToken] = useState(0)
  const [saving, setSaving] = useState(false)
  const { notify, clearAlert, AlertModal } = useAppAlert()
  const formRef = useRef<HTMLFormElement>(null)
  // school picker (กรณี admin ยังไม่ได้เลือกโรงเรียน)
  const [schoolDraft, setSchoolDraft] = useState({ name: '', department: '', area_office: '', district: '', province: '' })
  const [q, setQ] = useState('')
  const [results, setResults] = useState<{ id: string; name: string; area_office: string; district: string; province: string }[]>([])
  const [busy, setBusy] = useState(false)
  const [pickerErr, setPickerErr] = useState<string | null>(null)
  const [reselect, setReselect] = useState(false)   // กดเปลี่ยนโรงเรียน
  const searchParams = useSearchParams()
  const [activeTab, setActiveTab] = useState<SchoolSettingsTab>(() => {
    const tab = searchParams.get('tab')
    if (tab === 'integrations' || tab === 'leaders' || tab === 'login' || tab === 'branding') return tab
    return 'general'
  })
  const [viceDirectorName, setViceDirectorName] = useState('')
  const [actingDirector, setActingDirector] = useState('')
  const [actingDirectorPosition, setActingDirectorPosition] = useState('')
  const [actingToggleBusy, setActingToggleBusy] = useState(false)
  const [subjectGroupHeads, setSubjectGroupHeads] = useState<Record<string, { name: string; userId: string | null }>>({})
  const [staff, setStaff] = useState<StaffOption[]>([])
  const [directorUserId, setDirectorUserId] = useState<string | null>(null)
  const [directorName, setDirectorName] = useState('')
  const [viceDirectorUserId, setViceDirectorUserId] = useState<string | null>(null)
  const [academicHeadUserId, setAcademicHeadUserId] = useState<string | null>(null)
  const [academicHeadName, setAcademicHeadName] = useState('')
  const [bandLeads, setBandLeads] = useState<AcademicBandFields>({})
  const [measurementHeadUserId, setMeasurementHeadUserId] = useState<string | null>(null)
  const [measurementHeadName, setMeasurementHeadName] = useState('')
  const [actingDirectorUserId, setActingDirectorUserId] = useState<string | null>(null)
  // onboarding wizard
  const [step, setStep] = useState<number>(() => {
    const n = Number(searchParams.get('step'))
    return Number.isFinite(n) && n > 0 ? Math.min(n, ONBOARDING_STEPS.length - 1) : 0
  })
  const [stepSaving, setStepSaving] = useState(false)
  const [dmcImportAction, setDmcImportAction] = useState<DmcImportAction | null>(null)
  const [linkCopied, setLinkCopied] = useState(false)
  const generalFormRef = useRef<HTMLFormElement>(null)
  const loginFormRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    let active=true
    loadSchoolSettings(fetchMySchool,fetchSubjectGroupHeads,fetchSchoolStaff).then(({data,heads,staff:staffList}) => {
      if (!active) return
      if (data) {
        setSchool(data)
        setSchoolDraft({
          name: data.name || '',
          department: data.department || '',
          area_office: data.area_office || '',
          district: data.district || '',
          province: data.province || '',
        })
        setViceDirectorName(data.vice_director_name || '')
        setDirectorName(data.director_name || '')
        setActingDirector(data.acting_director || '')
        setActingDirectorPosition(data.acting_director_position || '')
        setDirectorUserId(data.director_user_id || null)
        setViceDirectorUserId(data.vice_director_user_id || null)
        setActingDirectorUserId(data.acting_director_user_id || null)
        setAcademicHeadUserId(data.academic_head_user_id || null)
        setAcademicHeadName(data.academic_head_name || '')
        setBandLeads(Object.fromEntries(ACADEMIC_BANDS.filter(({ field }) => field in data)
          .map(({ field }) => [field, data[field] ?? null])))
        setMeasurementHeadUserId(data.measurement_head_user_id || null)
        setMeasurementHeadName(data.measurement_head_name || '')
      } else setStep(0)
      setStaff(staffList as StaffOption[])
      setSubjectGroupHeads(heads || {})
    }).catch(e=>{if(active)setLoadError(e instanceof Error?e.message:'โหลดข้อมูลไม่สำเร็จ')})
      .finally(()=>{if(active)setLoading(false)})
    return ()=>{active=false}
  }, [reloadToken])

  const isPersonal = school.membership_kind === 'individual'
  const activeOnboardingSteps = isPersonal
    ? ONBOARDING_STEPS.filter(s => s.key !== 'login')
    : ONBOARDING_STEPS
  const visibleSettingTabs = isPersonal
    ? schoolSettingTabs.filter(t => t.key !== 'login')
    : schoolSettingTabs
  const effectiveTab: SchoolSettingsTab = isPersonal && activeTab === 'login' ? 'general' : activeTab

  const isViceDirectorActing = Boolean(
    (viceDirectorUserId && actingDirectorUserId && viceDirectorUserId === actingDirectorUserId)
    || (
      viceDirectorName.trim()
      && actingDirector.trim() === viceDirectorName.trim()
      && actingDirectorPosition.trim() === 'รองผู้อำนวยการ'
    ),
  )

  async function doSearch(v: string) {
    setQ(v)
    if (v.trim().length < 2) { setResults([]); return }
    try {setPickerErr(null);setResults(await searchSchools(v) as typeof results)}
    catch(e){setResults([]);setPickerErr(e instanceof Error?e.message:'ค้นหาโรงเรียนไม่สำเร็จ')}
  }
  const inOnboarding = searchParams.get('onboarding') === '1'
  function afterSchoolChosen() {
    // ผู้ใช้ใหม่ (onboarding) → ไปต่อขั้นตอนที่ 2 พร้อมโหลดข้อมูลโรงเรียนใหม่
    // ผู้ใช้เดิม (กดเปลี่ยนโรงเรียน) → reload ตามปกติ
    if (!school.id || inOnboarding) window.location.assign('/settings/school?onboarding=1&step=1')
    else window.location.reload()
  }
  async function saveSchoolIdentityStep() {
    const updates = {
      name: schoolDraft.name.trim(),
      department: schoolDraft.department.trim(),
      area_office: schoolDraft.area_office.trim(),
      district: schoolDraft.district.trim(),
      province: schoolDraft.province.trim(),
    }
    if (updates.name.length < 2) { setPickerErr('กรอกชื่อโรงเรียนอย่างน้อย 2 ตัวอักษร'); return }
    setStepSaving(true); setPickerErr(null); clearAlert()
    try {
      if (school.id) {
        const { error } = await saveSchool(school.id, updates)
        setStepSaving(false)
        if (error) { setPickerErr(error); return }
        setSchool(current => ({ ...current, ...updates }))
        goStep(1)
        return
      }
      const { error } = await createMySchool(updates)
      if (error) { setStepSaving(false); setPickerErr(error); return }
      afterSchoolChosen()
    } catch (e) {
      setStepSaving(false)
      setPickerErr(e instanceof Error ? e.message : 'บันทึกโรงเรียนไม่สำเร็จ')
    }
  }
  async function pickSchool(id: string) {
    setBusy(true); setPickerErr(null)
    try {
      const { error } = await setMySchool(id)
      if (error) {setPickerErr(error);return}
      afterSchoolChosen()
    } catch(e){setPickerErr(e instanceof Error?e.message:'เลือกโรงเรียนไม่สำเร็จ')}
    finally {setBusy(false)}
  }
  // ข้ามการตั้งค่าครั้งแรก → ใช้ระบบได้ในรอบนี้ (cookie session)
  // ครั้งถัดไปที่ login ถ้าตั้งค่ายังไม่ครบ (ไม่รวมโลโก้/Drive) จะเข้า onboarding อีก
  function skipOnboarding() {
    document.cookie = 'onboarding_skipped=1; path=/; samesite=lax'
    window.location.href = '/dashboard'
  }
  // นำทางระหว่างขั้นตอน (client-side ไม่ reload) — โรงเรียนถูกเลือกแล้วจึงข้ามได้อิสระ
  function goStep(n: number) {
    if (dmcImportAction?.importing) return
    const clamped = Math.max(0, Math.min(activeOnboardingSteps.length - 1, n))
    setStep(clamped)
    if (typeof window !== 'undefined') {
      const u = new URL(window.location.href)
      u.searchParams.set('onboarding', '1')
      u.searchParams.set('step', String(clamped))
      window.history.replaceState(null, '', u.toString())
      window.scrollTo({ top: 0 })
    }
  }

  useEffect(() => {
    const el = document.querySelector('.wizard-step.is-current')
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
    }
  }, [step])

  function finishOnboarding() {
    window.location.href = '/dashboard'
  }
  // บันทึกข้อมูลทั่วไปในขั้น onboarding แล้วไปต่อ
  async function saveGeneralStep() {
    if (!generalFormRef.current) { goStep(step + 1); return }
    setStepSaving(true); clearAlert()
    const fd = new FormData(generalFormRef.current)
    const updates = Object.fromEntries(
      ['name', 'department', 'area_office', 'district', 'province', 'address', 'phone', 'document_prefix']
        .map(k => [k, fd.get(k) as string | null]),
    )
    const { error } = await saveSchool(school.id || null, updates)
    setStepSaving(false)
    if (error) { notify('error', error); return }
    setSchool(s => ({ ...s, ...updates } as School))
    goStep(step + 1)
  }
  // บันทึกหน้าเข้าสู่ระบบ (รหัสโรงเรียน ฯลฯ) แล้วไปต่อ
  async function saveLoginStep() {
    if (!loginFormRef.current) { goStep(step + 1); return }
    setStepSaving(true); clearAlert()
    const fd = new FormData(loginFormRef.current)
    const updates = Object.fromEntries(
      ['code', 'program_name', 'created_by'].map(k => [k, fd.get(k) as string | null]),
    )
    const { error } = await saveSchool(school.id || null, updates)
    setStepSaving(false)
    if (error) { notify('error', error); return }
    setSchool(s => ({ ...s, ...updates } as School))
    goStep(step + 1)
  }
  // บันทึกผู้บริหาร + หัวหน้ากลุ่มสาระ แล้วไปต่อ
  function leaderFormPayload() {
    const changedBands: AcademicBandFields = {}
    for (const { field } of ACADEMIC_BANDS) {
      if (field in bandLeads && bandLeads[field] !== school[field]) changedBands[field] = bandLeads[field]
    }
    return {
      ...changedBands,
      director_name: directorName,
      director_user_id: directorUserId,
      vice_director_name: viceDirectorName,
      vice_director_user_id: viceDirectorUserId,
      acting_director: actingDirector,
      acting_director_position: actingDirectorPosition,
      acting_director_user_id: actingDirectorUserId,
      academic_head_name: academicHeadName,
      academic_head_user_id: academicHeadUserId,
      measurement_head_name: measurementHeadName,
      measurement_head_user_id: measurementHeadUserId,
    }
  }
  function applySavedLeaders(leaders?: Record<string, string | null>, heads?: Record<string, { name: string; userId: string | null }>) {
    if (leaders) {
      const savedBands: AcademicBandFields = {}
      for (const { field } of ACADEMIC_BANDS) if (field in leaders) savedBands[field] = leaders[field]
      setSchool(current => ({ ...current, ...savedBands }))
      if ('director_user_id' in leaders) setDirectorUserId(leaders.director_user_id)
      if ('director_name' in leaders) setDirectorName(leaders.director_name || '')
      if ('vice_director_user_id' in leaders) setViceDirectorUserId(leaders.vice_director_user_id)
      if ('vice_director_name' in leaders) setViceDirectorName(leaders.vice_director_name || '')
      if ('acting_director_user_id' in leaders) setActingDirectorUserId(leaders.acting_director_user_id)
      if ('acting_director' in leaders) setActingDirector(leaders.acting_director || '')
      if ('academic_head_user_id' in leaders) setAcademicHeadUserId(leaders.academic_head_user_id)
      if ('academic_head_name' in leaders) setAcademicHeadName(leaders.academic_head_name || '')
      if ('measurement_head_user_id' in leaders) setMeasurementHeadUserId(leaders.measurement_head_user_id)
      if ('measurement_head_name' in leaders) setMeasurementHeadName(leaders.measurement_head_name || '')
    }
    if (heads) setSubjectGroupHeads(heads)
  }
  async function saveLeadersStep() {
    setStepSaving(true); clearAlert()
    const leadersResult = await saveSchoolLeaders(leaderFormPayload())
    if (leadersResult.error) { setStepSaving(false); notify('error', leadersResult.error); return }
    applySavedLeaders(leadersResult.leaders)
    const headsResult = await saveSubjectGroupHeads(
      Object.fromEntries(SUBJECT_GROUPS.map(group => [group, subjectGroupHeads[group] || { name: '', userId: null }])),
    )
    if (!headsResult.error && headsResult.heads) setSubjectGroupHeads(headsResult.heads)
    setStaff(await fetchSchoolStaff() as StaffOption[])
    setStepSaving(false)
    if (headsResult.error) { notify('error', headsResult.error); return }
    goStep(step + 1)
  }

  async function copySchoolLogin() {
    if (!school.code) return
    const url = `${window.location.origin}/${String(school.code).trim().toLowerCase()}/login`
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      const field = document.createElement('textarea')
      field.value = url
      document.body.appendChild(field)
      field.select()
      document.execCommand('copy')
      document.body.removeChild(field)
    }
    setLinkCopied(true)
    notify('success', 'คัดลอกลิงก์แล้ว')
    window.setTimeout(() => setLinkCopied(false), 2500)
  }

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setSaving(true); clearAlert()
    const fd = new FormData(e.currentTarget)
    const updates = Object.fromEntries(
      ['name', 'department', 'area_office', 'district', 'province',
        'address', 'phone', 'document_prefix',
        'code', 'program_name', 'created_by']
        .filter(k => fd.has(k))
        .map(k => [k, fd.get(k) as string | null])
    )
    const { error } = await saveSchool(school.id || null, updates)
    const leadersResult = school.id ? await saveSchoolLeaders(leaderFormPayload()) : null
    const leadersError = leadersResult?.error || null
    if (leadersResult?.leaders) applySavedLeaders(leadersResult.leaders)
    const headsResult = school.id && !leadersError
      ? await saveSubjectGroupHeads(Object.fromEntries(SUBJECT_GROUPS.map(group => [group, subjectGroupHeads[group] || { name: '', userId: null }])))
      : null
    const headsError = headsResult?.error || null
    if (headsResult?.heads) setSubjectGroupHeads(headsResult.heads)
    if (school.id && !leadersError) setStaff(await fetchSchoolStaff() as StaffOption[])
    setSaving(false)
    if (error) notify('error', error)
    else if (leadersError) notify('error', leadersError)
    else if (headsError) notify('error', headsError)
    else {
      setSchool(s => ({
        ...s,
        ...Object.fromEntries(
          Object.entries(updates).map(([k, v]) => [k, typeof v === 'string' ? v.trim() || null : v]),
        ),
      } as School))
      notify('success', 'บันทึกข้อมูลเรียบร้อยแล้ว')
    }
  }

  async function toggleViceDirectorAsActing() {
    if (!school.id || actingToggleBusy) return

    if (isViceDirectorActing) {
      setActingToggleBusy(true)
      clearAlert()
      const { error } = await updateSchoolActingDirector({
        acting_director: null,
        acting_director_position: null,
        acting_director_user_id: null,
      })
      setActingToggleBusy(false)
      if (error) {
        notify('error', error)
        return
      }
      setActingDirector('')
      setActingDirectorPosition('')
      setActingDirectorUserId(null)
      setSchool(prev => ({
        ...prev,
        acting_director: '',
        acting_director_position: '',
      }))
      notify('success', 'ยกเลิกผู้รักษาการและบันทึกแล้ว')
      return
    }

    const viceDirector = viceDirectorName.trim()
    if (!viceDirector) {
      notify('error', 'กรุณากรอกชื่อรองผู้อำนวยการก่อน')
      return
    }

    setActingToggleBusy(true)
    clearAlert()
    const { error } = await updateSchoolActingDirector({
      vice_director_name: viceDirector,
      vice_director_user_id: viceDirectorUserId,
      acting_director: viceDirector,
      acting_director_user_id: viceDirectorUserId,
      acting_director_position: 'รองผู้อำนวยการ',
    })
    setActingToggleBusy(false)
    if (error) {
      notify('error', error)
      return
    }
    setActingDirector(viceDirector)
    setActingDirectorPosition('รองผู้อำนวยการ')
    setActingDirectorUserId(viceDirectorUserId)
    setSchool(prev => ({
      ...prev,
      vice_director_name: viceDirector,
      acting_director: viceDirector,
      acting_director_position: 'รองผู้อำนวยการ',
    }))
    notify('success', 'ตั้งรองผู้อำนวยการเป็นผู้รักษาการและบันทึกแล้ว')
  }

  function renderLeadersPanel(opts?: { showSaveCta?: boolean }) {
    return (
      <SchoolLeadersPanel
        bandLeads={bandLeads}
        onBandLeadChange={(field, id) => setBandLeads(current => ({ ...current, [field]: id }))}
        staff={staff}
        directorUserId={directorUserId}
        directorName={directorName}
        onDirectorChange={(userId, name) => { setDirectorUserId(userId); setDirectorName(name) }}
        onDirectorManual={setDirectorName}
        viceDirectorUserId={viceDirectorUserId}
        viceDirectorName={viceDirectorName}
        onViceDirectorChange={(userId, name) => { setViceDirectorUserId(userId); setViceDirectorName(name) }}
        onViceDirectorManual={setViceDirectorName}
        isViceDirectorActing={isViceDirectorActing}
        actingToggleBusy={actingToggleBusy}
        onToggleViceAsActing={toggleViceDirectorAsActing}
        actingDirectorUserId={actingDirectorUserId}
        actingDirector={actingDirector}
        onActingDirectorChange={(userId, name) => { setActingDirectorUserId(userId); setActingDirector(name) }}
        onActingDirectorManual={setActingDirector}
        actingDirectorPosition={actingDirectorPosition}
        onActingDirectorPositionChange={setActingDirectorPosition}
        academicHeadUserId={academicHeadUserId}
        academicHeadName={academicHeadName}
        onAcademicHeadChange={(userId, name) => { setAcademicHeadUserId(userId); setAcademicHeadName(name) }}
        onAcademicHeadManual={setAcademicHeadName}
        measurementHeadUserId={measurementHeadUserId}
        measurementHeadName={measurementHeadName}
        onMeasurementHeadChange={(userId, name) => { setMeasurementHeadUserId(userId); setMeasurementHeadName(name) }}
        onMeasurementHeadManual={setMeasurementHeadName}
        subjectGroupHeads={subjectGroupHeads}
        onSubjectGroupHeadChange={(group, slot) => setSubjectGroupHeads(prev => ({ ...prev, [group]: slot }))}
        showSaveCta={opts?.showSaveCta}
        saving={saving}
        onSaveClick={opts?.showSaveCta ? () => formRef.current?.requestSubmit() : undefined}
      />
    )
  }

  if (loading) {
    // ระหว่างโหลดหลังเลือกโรงเรียน ให้ค้างบน onboarding เต็มจอ ไม่เด้งไปเมนูตั้งค่า
    if (inOnboarding) {
      return (
        <div className="onboarding-wrap onboarding-wrap--full onboarding-wrap--wizard onboarding-modern">
          <div className="onboarding-orbs" aria-hidden />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '70vh', color: 'var(--text-3)', position: 'relative', zIndex: 1 }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ width: 44, height: 44, border: '3px solid var(--border)', borderTopColor: 'var(--primary)', borderRadius: '50%', margin: '0 auto 14px', animation: 'spin 0.8s linear infinite' }} />
              <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
              <div style={{ fontWeight: 700, color: 'var(--text-2)', marginBottom: 4 }}>กำลังโหลดการตั้งค่า</div>
              <div style={{ fontSize: 13 }}>เตรียมขั้นตอนตั้งค่าโรงเรียน...</div>
            </div>
          </div>
        </div>
      )
    }
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 300, color: 'var(--text-3)' }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{ width: 40, height: 40, border: '3px solid var(--border)', borderTopColor: 'var(--primary)', borderRadius: '50%', margin: '0 auto 12px', animation: 'spin 0.8s linear infinite' }} />
          <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
          กำลังโหลด...
        </div>
      </div>
    )
  }

  if (loadError) return <div className="grid min-h-[70vh] place-items-center p-6"><section className="w-full max-w-lg rounded-xl border border-stone-200 bg-white p-6 text-center shadow-sm"><h1 className="text-lg font-semibold text-stone-900">โหลดการตั้งค่าไม่สำเร็จ</h1><p role="alert" className="my-4 text-sm text-rose-700">{loadError}</p><button type="button" onClick={()=>{setLoadError(null);setLoading(true);setReloadToken(n=>n+1)}} className="btn btn-primary">ลองโหลดอีกครั้ง</button></section></div>

  // ── การ์ดเลือกโรงเรียนจากฐานข้อมูล (onboarding และเปลี่ยนโรงเรียน) ──
  const firstTime = !school.id
  const onboardingMode = firstTime || inOnboarding

  const schoolPickerCard = (
    <>
      {pickerErr && <div className="alert alert-error" style={{ marginBottom: 16 }}>{pickerErr}</div>}
      <div className="onboarding-card">
        <div className="onboarding-body">
          <p style={{ margin: '0 0 14px', color: 'var(--text-2)', fontSize: 14, lineHeight: 1.55 }}>
            ค้นหาชื่อโรงเรียนที่คุณดูแล และตรวจสอบจังหวัดกับอำเภอก่อนเลือก ข้อมูลที่คุณบันทึกจะอยู่ในพื้นที่ของโรงเรียนคุณ
          </p>
          <div className="onboarding-search">
            <svg className="onboarding-search-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
            <input className="form-input onboarding-search-input" aria-label="ค้นหาโรงเรียน" placeholder="ค้นหาชื่อโรงเรียน อย่างน้อย 2 ตัวอักษร" value={q} onChange={e => doSearch(e.target.value)} autoFocus />
          </div>
          <div className="onboarding-results">
            {results.map(r => (
              <button key={r.id} onClick={() => pickSchool(r.id)} disabled={busy} className="onboarding-result">
                <span className="onboarding-result-avatar" aria-hidden>{r.name?.trim().charAt(0) || '?'}</span>
                <span className="onboarding-result-text">
                  <span className="onboarding-result-name">{r.name}</span>
                  <span className="onboarding-result-meta">{[r.area_office, r.district, r.province].filter(Boolean).join(' · ') || 'ไม่มีข้อมูลพื้นที่'}</span>
                </span>
                <svg className="onboarding-result-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6" /></svg>
              </button>
            ))}
            {q.trim().length < 2 && results.length === 0 && (
              <div className="onboarding-empty">
                <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
                <p>เริ่มพิมพ์ชื่อโรงเรียนเพื่อค้นหาจากฐานข้อมูล</p>
              </div>
            )}
            {q.trim().length >= 2 && results.length === 0 && (
              <div className="onboarding-empty">
                <p style={{ fontWeight: 600, color: 'var(--text-2)' }}>ไม่พบ “{q.trim()}”</p>
                <p style={{ marginTop: 6, fontSize: 13, color: 'var(--text-3)' }}>
                  ให้สำนักงานเขตเพิ่มโรงเรียนในเมนู 「ฐานข้อมูลโรงเรียน」 ก่อน
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  )

  // ── Onboarding wizard เต็มจอ (ไม่มี sidebar) ──
  if (onboardingMode) {
    const currentStep = Math.max(0, Math.min(step, activeOnboardingSteps.length - 1))
    const meta = activeOnboardingSteps[currentStep]
    const lastIndex = activeOnboardingSteps.length - 1
    const isLast = currentStep === lastIndex
    const canNavigate = Boolean(school.id) && !dmcImportAction?.importing
    const progressPct = lastIndex > 0 ? (currentStep / lastIndex) * 100 : 100

    let primaryBtn: React.ReactNode = null
    if (meta.key === 'school') primaryBtn = <LoadingButton type="button" loading={stepSaving} onClick={saveSchoolIdentityStep} className="btn btn-primary btn-lg">บันทึกและไปต่อ</LoadingButton>
    else if (meta.key === 'general') primaryBtn = <LoadingButton type="button" loading={stepSaving} onClick={saveGeneralStep} className="btn btn-primary btn-lg">บันทึกและไปต่อ</LoadingButton>
    else if (meta.key === 'leaders') primaryBtn = <LoadingButton type="button" loading={stepSaving} onClick={saveLeadersStep} className="btn btn-primary btn-lg">บันทึกและไปต่อ</LoadingButton>
    else if (meta.key === 'login') primaryBtn = <LoadingButton type="button" loading={stepSaving} onClick={saveLoginStep} className="btn btn-primary btn-lg">บันทึกและไปต่อ</LoadingButton>
    else if (meta.key === 'branding' || meta.key === 'classrooms' || meta.key === 'drive') primaryBtn = <button type="button" onClick={() => goStep(currentStep + 1)} className="btn btn-primary btn-lg">ไปต่อ</button>
    else if (meta.key === 'import') {
      if (dmcImportAction?.canImport) {
        primaryBtn = (
          <LoadingButton
            type="button"
            loading={dmcImportAction.importing}
            loadingText={dmcImportAction.progressLabel}
            className="btn btn-primary btn-lg"
            onClick={async () => {
              const ok = await dmcImportAction.run()
              if (ok) goStep(currentStep + 1)
            }}
          >
            {dmcImportAction.label}
          </LoadingButton>
        )
      } else {
        primaryBtn = (
          <button type="button" className="btn btn-primary btn-lg" disabled title="เลือกและอ่านไฟล์ Excel ก่อน">
            เลือกไฟล์ก่อนนำเข้า
          </button>
        )
      }
    }
    else if (isLast) primaryBtn = <button type="button" onClick={finishOnboarding} className="btn btn-primary btn-lg">เสร็จสิ้น · เริ่มใช้งาน</button>

    return (
      <div className="onboarding-wrap onboarding-wrap--full onboarding-wrap--wizard onboarding-modern">
        <AlertModal />
        <div className="onboarding-orbs" aria-hidden />
        <header className="onboarding-topbar"><Link href="/"><Image src="/brand/jarnsek-logo.png" alt="" width={34} height={34} /><strong>จารย์เสก</strong></Link><Link href="/">หน้าแนะนำระบบ ↗</Link></header>
        <div className="onboarding-wizard">
          <aside className="wizard-rail">
            <div className="onboarding-brand"><span className="onboarding-brand-dot" />จารย์เสก · Jarn-Sek</div>
            <p className="wizard-rail-title">ตั้งค่าเริ่มต้น</p>
            <ol className="wizard-steps">
              {activeOnboardingSteps.map((s, i) => {
                const state = i === currentStep ? 'current' : i < currentStep ? 'done' : 'todo'
                const clickable = canNavigate && i !== currentStep
                return (
                  <li key={s.key} className={`wizard-step is-${state}`}>
                    <button type="button" disabled={!clickable} onClick={() => clickable && goStep(i)} className="wizard-step-btn" aria-current={i === currentStep ? 'step' : undefined}>
                      <span className="wizard-step-index">
                        {i < currentStep
                          ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
                          : i + 1}
                      </span>
                      <span className="wizard-step-label">{s.label}</span>
                    </button>
                  </li>
                )
              })}
            </ol>
            <button
              type="button"
              onClick={skipOnboarding}
              className="wizard-skip-all"
              title="ใช้งานได้ตอนนี้ แต่ถ้ายังตั้งค่าไม่ครบ ครั้งถัดไปที่เข้าสู่ระบบจะกลับมาหน้านี้"
            >
              ตั้งค่าภายหลัง
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </button>
            <p className="wizard-skip-hint">
              การตั้งค่าที่ยังไม่ครบจะกลับมาให้ทำต่อ เมื่อเข้าสู่ระบบครั้งถัดไป
            </p>
          </aside>

          <div className="wizard-main">
            <div className="wizard-progress" role="progressbar" aria-label="ตำแหน่งขั้นตอนตั้งค่า" aria-valuemin={0} aria-valuemax={lastIndex} aria-valuenow={currentStep}><div className="wizard-progress-bar" style={{ width: `${progressPct}%` }} /></div>
            <div className="wizard-head">
              <span className="wizard-head-badge">ขั้นตอนที่ {currentStep + 1} จาก {activeOnboardingSteps.length}</span>
              <div className="wizard-head-row">
                <span className="wizard-head-icon" aria-hidden>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    {meta.icon.split(' M').map((d, i) => <path key={i} d={i === 0 ? d : `M${d}`} />)}
                  </svg>
                </span>
                <div className="wizard-head-text">
                  <h1 className="wizard-title">{meta.title}</h1>
                  <p className="wizard-desc">{meta.key === 'summary' && isPersonal ? 'ตรวจสรุปการตั้งค่าแล้วเริ่มใช้งานได้ทันที (สมาชิกส่วนตัวไม่ต้องตั้งลิงก์โรงเรียน)' : meta.desc}</p>
                  {['branding', 'classrooms', 'import', 'drive'].includes(meta.key) && <p className="wizard-optional-note">ขั้นตอนนี้ทำภายหลังได้</p>}
                </div>
              </div>
            </div>

            <div className="wizard-content">
              {meta.key === 'school' && (
                <form onSubmit={e => { e.preventDefault(); void saveSchoolIdentityStep() }} className="card-padded school-settings-card">
                  {pickerErr && <div className="alert alert-error" style={{ marginBottom: 16 }}>{pickerErr}</div>}
                  <div className="school-form-grid">
                    <div className="school-field-wide">
                      <label className="form-label" htmlFor="onboarding-school-name">ชื่อโรงเรียน *</label>
                      <input id="onboarding-school-name" className="form-input" value={schoolDraft.name} onChange={e => setSchoolDraft(current => ({ ...current, name: e.target.value }))} placeholder="เช่น โรงเรียนหนองวัวซอพิทยาคม" autoFocus required />
                    </div>
                    {([
                      ['department', 'สังกัด', 'เช่น สำนักงานคณะกรรมการการศึกษาขั้นพื้นฐาน'],
                      ['area_office', 'สำนักงานเขตพื้นที่การศึกษา', 'เช่น สพม.อุดรธานี'],
                      ['district', 'อำเภอ', 'เช่น หนองวัวซอ'],
                      ['province', 'จังหวัด', 'เช่น อุดรธานี'],
                    ] as const).map(([key, label, placeholder]) => (
                      <div key={key}>
                        <label className="form-label" htmlFor={`onboarding-school-${key}`}>{label}</label>
                        <input id={`onboarding-school-${key}`} className="form-input" value={schoolDraft[key]} onChange={e => setSchoolDraft(current => ({ ...current, [key]: e.target.value }))} placeholder={placeholder} />
                      </div>
                    ))}
                  </div>
                </form>
              )}

              {meta.key === 'general' && (
                <form ref={generalFormRef} onSubmit={e => { e.preventDefault(); saveGeneralStep() }} className="card-padded school-settings-card">
                  <div className="school-form-grid">
                    <div className="school-field-wide">
                      <label className="form-label">ชื่อโรงเรียน *</label>
                      <input name="name" defaultValue={school.name || ''} className="form-input" required />
                    </div>
                    {[
                      { name: 'department', label: 'สังกัด', val: school.department },
                      { name: 'area_office', label: 'สำนักงานเขตพื้นที่การศึกษา', val: school.area_office },
                      { name: 'district', label: 'อำเภอ', val: school.district },
                      { name: 'province', label: 'จังหวัด', val: school.province },
                    ].map(f => (
                      <div key={f.name}>
                        <label className="form-label">{f.label}</label>
                        <input name={f.name} defaultValue={f.val || ''} className="form-input" />
                      </div>
                    ))}
                    <div className="school-field-wide">
                      <label className="form-label">ที่อยู่</label>
                      <textarea name="address" defaultValue={school.address} className="form-input" rows={3} />
                    </div>
                    <div>
                      <label className="form-label">เบอร์โทรศัพท์</label>
                      <input name="phone" defaultValue={school.phone} className="form-input" placeholder="0X-XXXX-XXXX" />
                    </div>
                    <div>
                      <label className="form-label">คำนำหน้าเลขหนังสือ</label>
                      <input name="document_prefix" defaultValue={school.document_prefix} className="form-input" placeholder="ศธ 04153/" />
                    </div>
                  </div>
                </form>
              )}

              {meta.key === 'leaders' && (
                <div className="card-padded school-settings-card school-settings-card--leaders">
                  {renderLeadersPanel()}
                </div>
              )}

              {meta.key === 'login' && !isPersonal && (
                <form
                  key={`wizard-login-${school.id}-${school.code || ''}-${school.program_name || ''}-${school.created_by || ''}`}
                  ref={loginFormRef}
                  onSubmit={e => { e.preventDefault(); saveLoginStep() }}
                  className="card-padded school-settings-card"
                >
                  <div className="school-form-grid school-form-grid-side">
                    <div>
                      <label className="form-label">URL โรงเรียน *</label>
                      <input name="code" defaultValue={school.code || ''} className="form-input" placeholder="เช่น bannong" pattern="[a-z0-9-]+" />
                      <p className="field-hint">ใช้ a-z, 0-9 และ - เท่านั้น · เป็นส่วนท้ายของลิงก์ /.../login</p>
                    </div>
                    <div>
                      <label className="form-label">ชื่อโปรแกรม</label>
                      <input name="program_name" defaultValue={school.program_name || ''} className="form-input" placeholder="ระบบ ปพ.5 ออนไลน์" />
                      <p className="field-hint">แสดงเป็นชื่อใหญ่บนหน้า login ของโรงเรียน</p>
                    </div>
                    <div>
                      <label className="form-label">ชื่อผู้สร้าง/ผู้ดูแล</label>
                      <input name="created_by" defaultValue={school.created_by || ''} className="form-input" />
                    </div>
                  </div>
                  {school.code && (
                    <div className="school-login-link">
                      <span>ลิงก์เข้าระบบ</span>
                      <code>{typeof window !== 'undefined' ? window.location.origin : ''}/{school.code}/login</code>
                    </div>
                  )}
                </form>
              )}

              {meta.key === 'branding' && (school.id ? (
                <div className="card-padded school-settings-card">
                  <div className="school-upload-stack">
                    <ImageUploadBox label="โลโก้โรงเรียน" value={school.logo_url || null} type="logo" schoolId={school.id} onUploaded={url => setSchool(s => ({ ...s, logo_url: url }))} />
                    <ImageUploadBox label="ตราโรงเรียน" value={school.stamp_url || null} type="stamp" schoolId={school.id} onUploaded={url => setSchool(s => ({ ...s, stamp_url: url }))} />
                  </div>
                </div>
              ) : <p className="wizard-guide-note">บันทึกข้อมูลโรงเรียนก่อนอัปโหลดโลโก้หรือตราโรงเรียน</p>)}

              {meta.key === 'classrooms' && (
                <div className="wizard-import">
                  <p className="wizard-guide-note" style={{ margin: '0 0 8px' }}>
                    กรอกปีการศึกษา ติ๊กชั้นที่เปิดสอนและจำนวนห้อง แล้วกดบันทึกครั้งเดียว — หรือข้ามไปก่อน แล้วให้ขั้น “นำเข้านักเรียน” สร้างห้องจากไฟล์ก็ได้
                  </p>
                  <ClassroomManager embedded />
                </div>
              )}

              {meta.key === 'import' && (
                <div className="wizard-import">
                  <p className="wizard-guide-note" style={{ margin: '0 0 8px' }}>
                    นำเข้ารายชื่อนักเรียนจากไฟล์ DMC ได้เลย — โหมด “ทั้งโรงเรียน” จะสร้างห้องเรียนที่ขาดให้อัตโนมัติ · ขั้นตอนนี้ไม่บังคับ ทำภายหลังได้
                  </p>
                  <DmcImportTool
                    hideImportButton
                    onActionChange={setDmcImportAction}
                  />
                </div>
              )}

              {meta.key === 'drive' && (
                <div className="card-padded school-settings-card school-settings-card--drive">
                  <GoogleDriveIntegrationPanel active={meta.key === 'drive'} />
                </div>
              )}

              {meta.key === 'summary' && (() => {
                const origin = typeof window !== 'undefined' ? window.location.origin : ''
                const schoolLoginUrl = school.code
                  ? `${origin}/${String(school.code).trim().toLowerCase()}/login`
                  : null
                const hasText = (v: unknown) => Boolean(String(v || '').trim())
                const generalOk = hasText(school.name) && (
                  hasText(school.area_office) || hasText(school.district) || hasText(school.province)
                  || hasText(school.address) || hasText(school.phone)
                )
                const leadersOk = hasText(directorName) || Boolean(directorUserId)
                  || hasText(academicHeadName) || Boolean(academicHeadUserId)
                  || hasText(viceDirectorName) || Boolean(viceDirectorUserId)
                const driveOk = Boolean(school.google_drive_folder_id)
                const rows: { label: string; ok: boolean; detail: string; optional?: boolean }[] = [
                  { label: 'โรงเรียน', ok: hasText(school.name), detail: school.name || 'ยังไม่ได้เลือก' },
                  {
                    label: 'ข้อมูลทั่วไป',
                    ok: generalOk,
                    detail: [school.area_office, school.district, school.province].filter(hasText).join(' · ') || 'ยังไม่ครบ',
                  },
                  {
                    label: 'ผู้บริหาร / ผู้รับผิดชอบ',
                    ok: leadersOk,
                    detail: [directorName && `ผอ. ${directorName}`, academicHeadName && `วิชาการ ${academicHeadName}`]
                      .filter(Boolean).join(' · ') || 'ยังไม่ระบุ',
                  },
                  ...(!isPersonal ? [{
                    label: 'หน้า login โรงเรียน',
                    ok: hasText(school.code),
                    detail: school.code ? `/${school.code}/login` : 'ยังไม่ได้ตั้ง URL',
                  }] : []),
                  {
                    label: 'โลโก้และตรา',
                    ok: Boolean(school.logo_url || school.stamp_url),
                    detail: [
                      school.logo_url ? 'มีโลโก้' : null,
                      school.stamp_url ? 'มีตรา' : null,
                    ].filter(Boolean).join(' · ') || 'ยังไม่อัปโหลด',
                    optional: true,
                  },
                  {
                    label: 'ชั้นเรียน / นำเข้านักเรียน',
                    ok: true,
                    detail: 'ตั้งค่าในขั้นตอนก่อนหน้า หรือทำภายหลังได้',
                    optional: true,
                  },
                  {
                    label: 'Google Drive',
                    ok: driveOk,
                    detail: driveOk ? 'เชื่อมต่อแล้ว' : 'ยังไม่เชื่อมต่อ',
                    optional: true,
                  },
                ]

                async function copySchoolLink() {
                  if (!schoolLoginUrl) return
                  try {
                    await navigator.clipboard.writeText(schoolLoginUrl)
                  } catch {
                    const ta = document.createElement('textarea')
                    ta.value = schoolLoginUrl
                    document.body.appendChild(ta)
                    ta.select()
                    document.execCommand('copy')
                    document.body.removeChild(ta)
                  }
                  setLinkCopied(true)
                  notify('success', 'คัดลอกลิงก์แล้ว — ส่งให้ครูในโรงเรียนได้เลย')
                  window.setTimeout(() => setLinkCopied(false), 2500)
                }

                return (
                  <div className="card-padded school-settings-card wizard-summary">
                    <ul className="wizard-summary-list">
                      {rows.map(row => (
                        <li key={row.label} className={`wizard-summary-item${row.ok ? ' is-ok' : ' is-pending'}`}>
                          <span className="wizard-summary-mark" aria-hidden>
                            {row.ok ? '✓' : '·'}
                          </span>
                          <span className="wizard-summary-body">
                            <strong>
                              {row.label}
                              {row.optional && !row.ok ? <em> · ไม่บังคับ</em> : null}
                            </strong>
                            <span>{row.detail}</span>
                          </span>
                        </li>
                      ))}
                    </ul>

                    {isPersonal ? (
                      <div className="wizard-summary-link">
                        <div className="wizard-summary-link__text">
                          <span>โหมดสมาชิกส่วนตัว (ใช้งาน 1 บัญชี)</span>
                          <p>ไม่ต้องสร้างลิงก์โรงเรียนสำหรับครูหลายคน สามารถเข้าสู่ระบบผ่านหน้าหลัก jarnsek.com ได้เลย</p>
                        </div>
                      </div>
                    ) : schoolLoginUrl ? (
                      <div className="wizard-summary-link">
                        <div className="wizard-summary-link__text">
                          <span>ลิงก์เข้าสู่ระบบของโรงเรียน</span>
                          <code>{schoolLoginUrl}</code>
                          <p>คัดลอกแล้วส่งให้ครูในโรงเรียน เพื่อให้เข้าใช้งานได้ทันที</p>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => { void copySchoolLink() }}
                        >
                          {linkCopied ? 'คัดลอกแล้ว' : 'คัดลอกลิงก์'}
                        </button>
                      </div>
                    ) : (
                      <div className="wizard-summary-link wizard-summary-link--warn">
                        <div className="wizard-summary-link__text">
                          <span>ยังไม่มีลิงก์โรงเรียน</span>
                          <p>ย้อนกลับไปขั้น「สร้างหน้า login」เพื่อตั้ง URL โรงเรียนก่อน</p>
                        </div>
                        <button type="button" className="btn btn-secondary" onClick={() => goStep(activeOnboardingSteps.findIndex(s => s.key === 'login'))}>
                          ไปตั้งค่า login
                        </button>
                      </div>
                    )}
                  </div>
                )
              })()}
            </div>

            <div className="wizard-footer">
              {currentStep > 0
                ? <button type="button" disabled={dmcImportAction?.importing} onClick={() => goStep(currentStep - 1)} className="btn btn-secondary">← ย้อนกลับ</button>
                : <span />}
              <div className="wizard-footer-right">
                {currentStep > 0 && !isLast && (
                  <button type="button" disabled={dmcImportAction?.importing} onClick={() => goStep(currentStep + 1)} className="onboarding-later">ข้ามขั้นตอนนี้</button>
                )}
                {primaryBtn}
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // ── กดเปลี่ยนโรงเรียน (มีโรงเรียนอยู่แล้ว) → ตัวเลือกแบบเรียบง่าย ไม่เต็มจอ ──
  if (reselect) return (
    <div className="onboarding-wrap">
      <div className="onboarding-inner">
        <div className="onboarding-hero">
          <div className="onboarding-badge" aria-hidden>
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 21h18" /><path d="M5 21V7l7-4 7 4v14" /><path d="M9 21v-6h6v6" /><path d="M9 9h.01M15 9h.01M9 12h.01M15 12h.01" />
            </svg>
          </div>
          <h1 className="onboarding-title">เปลี่ยนโรงเรียน</h1>
          <p className="onboarding-subtitle">ค้นหาและเลือกโรงเรียนจากฐานข้อมูลที่ต้องการใช้งาน</p>
        </div>
        {schoolPickerCard}
        <div style={{ textAlign: 'center', marginTop: 18 }}>
          <button onClick={() => setReselect(false)} className="onboarding-back">← กลับไปหน้าตั้งค่าโรงเรียน</button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="page-stack">
      <AlertModal />

      <form
        key={school.id ? `school-form-${school.id}-${school.code || ''}-${school.program_name || ''}-${school.created_by || ''}` : 'school-form-new'}
        ref={formRef}
        onSubmit={save}
        className="school-settings-form"
      >
        <section className="control-card school-settings-head">
          <div>
            <div className="section-title" style={{ marginBottom: 2 }}>ข้อมูลโรงเรียน</div>
            <p>{isPersonal ? 'ชื่อ ที่อยู่ ผู้ลงนาม และโลโก้สำหรับพิมพ์ ปพ.5 / ปพ.6' : 'ชื่อ ที่อยู่ ผู้ลงนาม โลโก้ และลิงก์ที่ครูใช้เข้าโรงเรียน'}</p>
          </div>
          <div className="school-settings-head-actions">
            {!isPersonal && school.code && <span className="badge badge-success school-settings-code">/{school.code}</span>}
            <button
              type="button"
              onClick={() => { setReselect(true); setQ(''); setResults([]) }}
              className="btn btn-ghost school-settings-reselect"
            >
              เปลี่ยนโรงเรียน
            </button>
            {effectiveTab !== 'integrations' && (
              <LoadingButton
                type="submit"
                loading={saving}
                className="btn btn-primary school-settings-save-top"
              >
                บันทึก
              </LoadingButton>
            )}
          </div>
        </section>
        <nav className="school-settings-tabs" aria-label="ตั้งค่าข้อมูลโรงเรียน" role="tablist">
          {visibleSettingTabs.map(tab => {
            const isActive = effectiveTab === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`school-settings-tab ${isActive ? 'is-active' : ''}`}
                role="tab"
                aria-selected={isActive}
                title={tab.label}
              >
                <SchoolTabIcon d={tab.icon} />
                <span>{tab.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="school-settings-panels">
          <section
            className="card-padded school-settings-card"
            style={{ display: effectiveTab === 'general' ? 'block' : 'none' }}
            role="tabpanel"
          >
              <div className="school-card-head">
                <div>
                  <div className="section-title">ข้อมูลทั่วไป</div>
                  <p>ข้อมูลที่ใช้บนเอกสารราชการและรายงานของโรงเรียน</p>
                </div>
              </div>
              <div className="school-form-grid">
                <div className="school-field-wide">
                  <label className="form-label">ชื่อโรงเรียน *</label>
                  <input name="name" defaultValue={school.name || ''} className="form-input" required />
                </div>
                {[
                  { name: 'department', label: 'สังกัด', val: school.department },
                  { name: 'area_office', label: 'สำนักงานเขตพื้นที่การศึกษา', val: school.area_office },
                  { name: 'district', label: 'อำเภอ', val: school.district },
                  { name: 'province', label: 'จังหวัด', val: school.province },
                ].map(f => (
                  <div key={f.name}>
                    <label className="form-label">{f.label}</label>
                    <input name={f.name} defaultValue={f.val || ''} className="form-input" />
                  </div>
                ))}
                <div className="school-field-wide">
                  <label className="form-label">ที่อยู่</label>
                  <textarea name="address" defaultValue={school.address} className="form-input" rows={3} />
                </div>
                <div>
                  <label className="form-label">เบอร์โทรศัพท์</label>
                  <input name="phone" defaultValue={school.phone} className="form-input" placeholder="0X-XXXX-XXXX" />
                </div>
                <div>
                  <label className="form-label">คำนำหน้าเลขหนังสือ</label>
                  <input name="document_prefix" defaultValue={school.document_prefix} className="form-input" placeholder="ศธ 04153/" />
                </div>
              </div>
          </section>

          <section
            className="card-padded school-settings-card school-settings-card--leaders"
            style={{ display: effectiveTab === 'leaders' ? 'block' : 'none' }}
            role="tabpanel"
          >
            <div className="school-card-head">
              <div>
                <div className="section-title">ผู้บริหารและผู้รับผิดชอบ</div>
                <p>เลือกจากรายชื่อในระบบ หรือพิมพ์ชื่อเอง แล้วบันทึกเพื่อเพิ่มเป็นบุคลากรของโรงเรียน</p>
              </div>
            </div>
            {renderLeadersPanel()}
          </section>

          {!isPersonal && (
          <section
            className="card-padded school-settings-card"
            style={{ display: effectiveTab === 'login' ? 'block' : 'none' }}
            role="tabpanel"
          >
              <div className="school-card-head">
                <div>
                  <div className="section-title">ลิงก์เข้าโรงเรียน</div>
                  <p>ลิงก์นี้คือหน้าเข้าสู่ระบบของครูและบุคลากร</p>
                </div>
              </div>
              <div className="school-form-grid school-form-grid-side">
                <div>
                  <label className="form-label">URL โรงเรียน *</label>
                  <input name="code" defaultValue={school.code || ''} className="form-input" placeholder="เช่น bannong" pattern="[a-z0-9-]+" />
                  <p className="field-hint">ใช้ a-z, 0-9 และ - เท่านั้น · เป็นส่วนท้ายของลิงก์ /.../login</p>
                </div>
                <div>
                  <label className="form-label">ชื่อโปรแกรม</label>
                  <input name="program_name" defaultValue={school.program_name || ''} className="form-input" placeholder="ระบบ ปพ.5 ออนไลน์" />
                  <p className="field-hint">แสดงเป็นชื่อใหญ่บนหน้า login ของโรงเรียน</p>
                </div>
                <div>
                  <label className="form-label">ชื่อผู้สร้าง/ผู้ดูแล</label>
                  <input name="created_by" defaultValue={school.created_by || ''} className="form-input" />
                </div>
              </div>
              {school.code && (
                <div className="school-login-link school-login-link--row">
                  <div>
                    <span>ลิงก์ที่ครูใช้เข้าโรงเรียน</span>
                    <code>{typeof window !== 'undefined' ? window.location.origin : ''}/{school.code}/login</code>
                  </div>
                  <button type="button" className="btn btn-secondary" onClick={() => void copySchoolLogin()}>
                    {linkCopied ? 'คัดลอกแล้ว' : 'คัดลอกลิงก์'}
                  </button>
                </div>
              )}
          </section>
          )}

          {school.id && (
            <section
              className="card-padded school-settings-card"
              style={{ display: effectiveTab === 'branding' ? 'block' : 'none' }}
              role="tabpanel"
            >
                <div className="school-card-head">
                  <div>
                    <div className="section-title">โลโก้และตราโรงเรียน</div>
                    <p>ใช้สำหรับพิมพ์ ปพ.5, ปพ.6 และรายงาน</p>
                  </div>
                </div>
                <div className="school-upload-stack">
                  <ImageUploadBox
                    label="โลโก้โรงเรียน"
                    value={school.logo_url || null}
                    type="logo"
                    schoolId={school.id}
                    onUploaded={url => setSchool(s => ({ ...s, logo_url: url }))}
                  />
                  <ImageUploadBox
                    label="ตราโรงเรียน"
                    value={school.stamp_url || null}
                    type="stamp"
                    schoolId={school.id}
                    onUploaded={url => setSchool(s => ({ ...s, stamp_url: url }))}
                  />
                </div>
            </section>
          )}

          {school.id && (
            <section
              className={`card-padded school-settings-card${effectiveTab === 'integrations' ? ' school-settings-card--drive' : ''}`}
              style={{ display: effectiveTab === 'integrations' ? 'block' : 'none' }}
              role="tabpanel"
            >
              <GoogleDriveIntegrationPanel active={effectiveTab === 'integrations'} />
            </section>
          )}
        </div>

        {effectiveTab !== 'integrations' ? (
          <div className="school-save-bar">
            <div>
              <strong>{school.name || 'ข้อมูลโรงเรียน'}</strong>
              <span>ตรวจข้อมูลในแท็บนี้แล้วกดบันทึก</span>
            </div>
            <LoadingButton type="submit" loading={saving} className="btn btn-primary btn-lg">บันทึกข้อมูล</LoadingButton>
          </div>
        ) : (
          <div className="school-save-bar school-save-bar--drive">
            <div>
              <strong>{school.name || 'ข้อมูลโรงเรียน'}</strong>
              <span>การเชื่อมต่อ Google Drive บันทึกทันทีเมื่อกดปุ่มเชื่อมต่อ — ไม่ต้องกดบันทึกฟอร์ม</span>
            </div>
          </div>
        )}
      </form>
    </div>
  )
}
