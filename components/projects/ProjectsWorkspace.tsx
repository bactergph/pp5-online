'use client'

import { useCallback, useMemo, useState } from 'react'
import AppAlertModal from '@/components/AppAlertModal'
import LoadingButton from '@/components/LoadingButton'
import ProjectPrintModal from './ProjectPrintModal'
import './projects.css'
import {
  createProjectApproval,
  deleteProject,
  deleteProjectApproval,
  deleteProjectItem,
  editProjectApproval,
  fetchProjectsWorkspace,
  saveProject,
  saveProjectItemsBatch,
  saveProjectSettings,
  updateProjectItem,
  type ProjectsWorkspacePayload,
} from '@/app/(shell)/projects/actions'
import {
  computeProjectSummary,
  formatBaht,
  formatQty,
  formatThaiDate,
  numberToThaiText,
  parseProjectItemsFromClipboard,
  PROJECT_DEPARTMENT_GROUPS,
  PROJECT_STATUSES,
  roundCurrency,
  type ProjectDepartmentGroup,
  type ProjectItemBalance,
  type ProjectSettings,
  type ProjectStatus,
  type SchoolProject,
  type SchoolProjectApproval,
} from '@/lib/projects'
import {
  buildApprovalDocumentHtml,
  buildCompletionReportHtml,
  type ProjectPrintLayout,
} from '@/lib/project-documents'

type TabId = 'overview' | 'projects' | 'materials' | 'approvals' | 'transactions' | 'settings'

type AlertState = {
  open: boolean
  type: 'success' | 'error' | 'confirm'
  title: string
  message: string
  confirmTone?: 'danger' | 'primary'
  confirmLabel?: string
  onConfirm?: () => void
}

type DraftMaterialRow = {
  key: string
  name: string
  qty: string
  unit: string
  unit_price: string
  total_amount: string
}

type ApprovalFormRow = {
  item: ProjectItemBalance
  selected: boolean
  qty: string
  amount: string
}

type PrintTarget =
  | { kind: 'approval'; project: SchoolProject; approval: SchoolProjectApproval }
  | { kind: 'report'; project: SchoolProject }

function todayIso(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function createRequestId(): string {
  return `REQ-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

function emptyDraftRow(): DraftMaterialRow {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: '',
    qty: '',
    unit: '',
    unit_price: '',
    total_amount: '',
  }
}

function statusBadgeClass(status: ProjectStatus): string {
  switch (status) {
    case 'อนุมัติ':
      return 'badge badge-info'
    case 'เสร็จสิ้น':
      return 'badge badge-success'
    case 'รออนุมัติ':
      return 'badge badge-warning'
    case 'ยกเลิก':
      return 'badge badge-danger'
    default:
      return 'badge'
  }
}

export default function ProjectsWorkspace({ initialData }: { initialData: ProjectsWorkspacePayload }) {
  const [data, setData] = useState<ProjectsWorkspacePayload>(initialData)
  const [activeTab, setActiveTab] = useState<TabId>('overview')
  const [fiscalYearFilter, setFiscalYearFilter] = useState<string>(initialData.settings.fiscal_year || 'all')
  const [deptFilter, setDeptFilter] = useState<string>('all')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedProjectId, setSelectedProjectId] = useState<string>(initialData.projects[0]?.id || '')
  const [busy, setBusy] = useState(false)

  const [alert, setAlert] = useState<AlertState>({
    open: false,
    type: 'success',
    title: '',
    message: '',
  })

  // Project create/edit modal
  const [projectModalOpen, setProjectModalOpen] = useState(false)
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null)
  const [projectForm, setProjectForm] = useState({
    fiscal_year: initialData.settings.fiscal_year || '2569',
    name: '',
    department_group: 'บริหารวิชาการ' as ProjectDepartmentGroup,
    budget: '',
    status: 'อนุมัติ' as ProjectStatus,
    handler_user_id: initialData.currentUser.id,
    handler_name: initialData.currentUser.fullName,
    planned_date: '',
  })
  const [projectInitialItems, setProjectInitialItems] = useState<DraftMaterialRow[]>([])

  // Materials batch add & clipboard paste
  const [batchRows, setBatchRows] = useState<DraftMaterialRow[]>([emptyDraftRow()])
  const [pasteBoxOpen, setPasteBoxOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [editingItemId, setEditingItemId] = useState<string | null>(null)
  const [editItemDraft, setEditItemDraft] = useState({
    name: '',
    qty: '',
    unit: '',
    unit_price: '',
    total_amount: '',
  })

  // Approval create/edit modal
  const [approvalModalOpen, setApprovalModalOpen] = useState(false)
  const [editingApproval, setEditingApproval] = useState<SchoolProjectApproval | null>(null)
  const [approvalProject, setApprovalProject] = useState<SchoolProject | null>(null)
  const [approvalRows, setApprovalRows] = useState<ApprovalFormRow[]>([])
  const [approvalForm, setApprovalForm] = useState({
    approval_date: todayIso(),
    with_plan: false,
    plan_detail: '',
    estimator_1: initialData.settings.price_estimator_1 || '',
    estimator_2: initialData.settings.price_estimator_2 || '',
    handler_name: initialData.currentUser.fullName || '',
    request_id: '',
  })

  // Settings form
  const [settingsForm, setSettingsForm] = useState<Omit<ProjectSettings, 'school_id'>>({
    fiscal_year: initialData.settings.fiscal_year,
    planning_head: initialData.settings.planning_head,
    finance_name: initialData.settings.finance_name,
    purchasing_name: initialData.settings.purchasing_name,
    head_academic: initialData.settings.head_academic,
    head_general: initialData.settings.head_general,
    head_budget: initialData.settings.head_budget,
    head_personnel: initialData.settings.head_personnel,
    price_estimator_1: initialData.settings.price_estimator_1,
    price_estimator_2: initialData.settings.price_estimator_2,
  })

  // Print preview modal
  const [printTarget, setPrintTarget] = useState<PrintTarget | null>(null)

  // Filters for approvals & transactions
  const [historyProjectFilter, setHistoryProjectFilter] = useState<string>('all')
  const [txSearch, setTxSearch] = useState('')

  const showSuccess = useCallback((title: string, message: string) => {
    setAlert({ open: true, type: 'success', title, message })
  }, [])

  const showError = useCallback((message: string, title = 'ดำเนินการไม่สำเร็จ') => {
    setAlert({ open: true, type: 'error', title, message })
  }, [])

  const refreshWorkspace = useCallback(async () => {
    const fresh = await fetchProjectsWorkspace()
    setData(fresh)
    setSettingsForm({
      fiscal_year: fresh.settings.fiscal_year,
      planning_head: fresh.settings.planning_head,
      finance_name: fresh.settings.finance_name,
      purchasing_name: fresh.settings.purchasing_name,
      head_academic: fresh.settings.head_academic,
      head_general: fresh.settings.head_general,
      head_budget: fresh.settings.head_budget,
      head_personnel: fresh.settings.head_personnel,
      price_estimator_1: fresh.settings.price_estimator_1,
      price_estimator_2: fresh.settings.price_estimator_2,
    })
    return fresh
  }, [])

  // Fiscal years available
  const fiscalYears = useMemo(() => {
    const set = new Set<string>()
    if (data.settings.fiscal_year) set.add(data.settings.fiscal_year)
    for (const p of data.projects) {
      if (p.fiscal_year) set.add(p.fiscal_year)
    }
    return [...set].sort((a, b) => b.localeCompare(a, 'th'))
  }, [data.projects, data.settings.fiscal_year])

  // Summaries per project
  const summaryMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeProjectSummary>>()
    const approvalCounts = new Map<string, number>()
    for (const a of data.approvals) {
      approvalCounts.set(a.project_id, (approvalCounts.get(a.project_id) || 0) + 1)
    }
    for (const project of data.projects) {
      map.set(
        project.id,
        computeProjectSummary(project, data.items, data.transactions, approvalCounts.get(project.id) || 0),
      )
    }
    return map
  }, [data.projects, data.items, data.transactions, data.approvals])

  const projectById = useMemo(() => new Map(data.projects.map(p => [p.id, p])), [data.projects])

  // Filtered projects for overview & projects tab
  const yearProjects = useMemo(() => {
    if (fiscalYearFilter === 'all') return data.projects
    return data.projects.filter(p => p.fiscal_year === fiscalYearFilter)
  }, [data.projects, fiscalYearFilter])

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return yearProjects.filter(p => {
      if (deptFilter !== 'all' && p.department_group !== deptFilter) return false
      if (statusFilter !== 'all' && p.status !== statusFilter) return false
      if (q && !p.name.toLowerCase().includes(q) && !p.handler_name.toLowerCase().includes(q)) return false
      return true
    })
  }, [yearProjects, deptFilter, statusFilter, searchQuery])

  // Overview KPIs
  const overviewStats = useMemo(() => {
    let totalBudget = 0
    let totalSpent = 0
    const byDept = PROJECT_DEPARTMENT_GROUPS.map(group => ({
      group,
      count: 0,
      budget: 0,
      spent: 0,
    }))
    const deptIdx = new Map(byDept.map((d, i) => [d.group, i]))

    for (const p of yearProjects) {
      const s = summaryMap.get(p.id)
      const budget = p.budget
      const spent = s?.spent || 0
      totalBudget = roundCurrency(totalBudget + budget)
      totalSpent = roundCurrency(totalSpent + spent)
      const idx = deptIdx.get(p.department_group)
      if (idx !== undefined) {
        byDept[idx].count += 1
        byDept[idx].budget = roundCurrency(byDept[idx].budget + budget)
        byDept[idx].spent = roundCurrency(byDept[idx].spent + spent)
      }
    }

    const totalRemaining = roundCurrency(totalBudget - totalSpent)
    const pct = totalBudget > 0 ? Math.min(100, Math.round((totalSpent / totalBudget) * 1000) / 10) : 0

    // Upcoming within 14 days
    const now = new Date()
    const startMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    const endMs = startMs + 14 * 86400000
    const upcoming = yearProjects
      .filter(p => {
        if (!p.planned_date || p.status === 'เสร็จสิ้น' || p.status === 'ยกเลิก') return false
        const t = new Date(`${p.planned_date}T00:00:00`).getTime()
        return t >= startMs && t <= endMs
      })
      .sort((a, b) => (a.planned_date || '').localeCompare(b.planned_date || ''))

    return {
      totalBudget,
      totalSpent,
      totalRemaining,
      pct,
      projectCount: yearProjects.length,
      byDept,
      upcoming,
    }
  }, [yearProjects, summaryMap])

  const activeMaterialProject = useMemo(() => {
    if (selectedProjectId && projectById.has(selectedProjectId)) {
      return projectById.get(selectedProjectId)!
    }
    return data.projects[0] || null
  }, [selectedProjectId, projectById, data.projects])

  const activeMaterialSummary = useMemo(() => {
    if (!activeMaterialProject) return null
    return summaryMap.get(activeMaterialProject.id) || null
  }, [activeMaterialProject, summaryMap])

  const filteredApprovals = useMemo(() => {
    return data.approvals.filter(a => {
      if (historyProjectFilter !== 'all' && a.project_id !== historyProjectFilter) return false
      return true
    })
  }, [data.approvals, historyProjectFilter])

  const filteredTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase()
    return data.transactions.filter(tx => {
      if (historyProjectFilter !== 'all' && tx.project_id !== historyProjectFilter) return false
      if (q) {
        const projName = projectById.get(tx.project_id)?.name.toLowerCase() || ''
        if (!tx.item_name.toLowerCase().includes(q) && !projName.includes(q)) return false
      }
      return true
    })
  }, [data.transactions, historyProjectFilter, txSearch, projectById])

  const buildPrintHtml = useCallback(
    (layout: ProjectPrintLayout) => {
      if (!printTarget) return ''
      if (printTarget.kind === 'approval') {
        return buildApprovalDocumentHtml({
          school: data.school,
          settings: data.settings,
          project: printTarget.project,
          approval: printTarget.approval,
          layout,
        })
      }
      return buildCompletionReportHtml({
        school: data.school,
        settings: data.settings,
        project: printTarget.project,
        approvals: data.approvals,
        transactions: data.transactions,
        layout,
      })
    },
    [printTarget, data.school, data.settings, data.approvals, data.transactions],
  )

  // ── Project CRUD handlers ──
  function openCreateProjectModal() {
    setEditingProjectId(null)
    setProjectForm({
      fiscal_year: data.settings.fiscal_year || '2569',
      name: '',
      department_group: 'บริหารวิชาการ',
      budget: '',
      status: 'อนุมัติ',
      handler_user_id: data.currentUser.id,
      handler_name: data.currentUser.fullName,
      planned_date: '',
    })
    setProjectInitialItems([])
    setProjectModalOpen(true)
  }

  function openEditProjectModal(project: SchoolProject) {
    setEditingProjectId(project.id)
    setProjectForm({
      fiscal_year: project.fiscal_year,
      name: project.name,
      department_group: project.department_group,
      budget: String(project.budget),
      status: project.status,
      handler_user_id: project.handler_user_id || '',
      handler_name: project.handler_name,
      planned_date: project.planned_date || '',
    })
    setProjectInitialItems([])
    setProjectModalOpen(true)
  }

  async function handleSaveProject(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await saveProject({
        id: editingProjectId || undefined,
        fiscal_year: projectForm.fiscal_year,
        name: projectForm.name,
        department_group: projectForm.department_group,
        budget: Number(projectForm.budget || 0),
        status: projectForm.status,
        handler_user_id: projectForm.handler_user_id || null,
        handler_name: projectForm.handler_name,
        planned_date: projectForm.planned_date || null,
        initial_items: editingProjectId ? undefined : projectInitialItems,
      })
      await refreshWorkspace()
      if (res.projectId) setSelectedProjectId(res.projectId)
      setProjectModalOpen(false)
      showSuccess(
        editingProjectId ? 'บันทึกการแก้ไขโครงการแล้ว' : 'สร้างโครงการใหม่สำเร็จ',
        `โครงการ "${projectForm.name.trim()}" ถูกบันทึกเรียบร้อยแล้ว`,
      )
    } catch (err) {
      showError(err instanceof Error ? err.message : 'บันทึกโครงการไม่สำเร็จ')
    } finally {
      setBusy(false)
    }
  }

  function confirmDeleteProject(project: SchoolProject) {
    setAlert({
      open: true,
      type: 'confirm',
      title: 'ยืนยันการลบโครงการ',
      message: `ต้องการลบโครงการ "${project.name}" พร้อมรายการวัสดุและประวัติเบิกจ่ายทั้งหมดใช่หรือไม่?`,
      confirmTone: 'danger',
      confirmLabel: 'ลบโครงการ',
      onConfirm: async () => {
        setBusy(true)
        try {
          await deleteProject(project.id)
          const fresh = await refreshWorkspace()
          if (selectedProjectId === project.id) {
            setSelectedProjectId(fresh.projects[0]?.id || '')
          }
          showSuccess('ลบโครงการแล้ว', `ลบโครงการ "${project.name}" เรียบร้อยแล้ว`)
        } catch (err) {
          showError(err instanceof Error ? err.message : 'ลบโครงการไม่สำเร็จ')
        } finally {
          setBusy(false)
        }
      },
    })
  }

  // ── Materials handlers ──
  function updateDraftRow(
    list: DraftMaterialRow[],
    setList: React.Dispatch<React.SetStateAction<DraftMaterialRow[]>>,
    key: string,
    field: keyof DraftMaterialRow,
    value: string,
  ) {
    setList(
      list.map(row => {
        if (row.key !== key) return row
        const next = { ...row, [field]: value }
        if (field === 'qty' || field === 'unit_price') {
          const q = Number(next.qty)
          const p = Number(next.unit_price)
          if (next.qty !== '' && next.unit_price !== '' && Number.isFinite(q) && Number.isFinite(p) && q >= 0 && p >= 0) {
            next.total_amount = String(roundCurrency(q * p))
          }
        }
        return next
      }),
    )
  }

  function handleParseClipboard() {
    const parsed = parseProjectItemsFromClipboard(pasteText)
    if (parsed.length === 0) {
      showError('ไม่พบรายการวัสดุจากข้อความที่วาง กรุณาคัดลอกจาก Excel หรือ Google Sheets แล้วลองใหม่')
      return
    }
    const newRows: DraftMaterialRow[] = parsed.map(item => ({
      key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: item.name,
      qty: item.qty !== null ? String(item.qty) : '',
      unit: item.unit,
      unit_price: item.unit_price !== null ? String(item.unit_price) : '',
      total_amount: String(item.total_amount),
    }))
    setBatchRows(prev => {
      const nonEmpty = prev.filter(r => r.name.trim() !== '')
      return [...nonEmpty, ...newRows]
    })
    setPasteText('')
    setPasteBoxOpen(false)
    showSuccess('นำเข้ารายการลงตารางแล้ว', `พบ ${parsed.length} รายการ ตรวจสอบความถูกต้องแล้วกด "บันทึกรายการวัสดุ"`)
  }

  async function handleSaveBatchItems() {
    if (!activeMaterialProject) return
    const valid = batchRows.filter(r => r.name.trim() !== '')
    if (valid.length === 0) {
      showError('กรุณากรอกชื่อรายการวัสดุอย่างน้อย 1 รายการ')
      return
    }
    setBusy(true)
    try {
      const res = await saveProjectItemsBatch(activeMaterialProject.id, valid)
      await refreshWorkspace()
      setBatchRows([emptyDraftRow()])
      showSuccess('บันทึกรายการวัสดุสำเร็จ', `เพิ่มรายการวัสดุ ${res.count} รายการในโครงการแล้ว`)
    } catch (err) {
      showError(err instanceof Error ? err.message : 'บันทึกรายการวัสดุไม่สำเร็จ')
    } finally {
      setBusy(false)
    }
  }

  function startEditItem(item: ProjectItemBalance) {
    setEditingItemId(item.id)
    setEditItemDraft({
      name: item.name,
      qty: item.qty !== null ? String(item.qty) : '',
      unit: item.unit,
      unit_price: item.unit_price !== null ? String(item.unit_price) : '',
      total_amount: String(item.total_amount),
    })
  }

  async function handleSaveEditItem(itemId: string) {
    setBusy(true)
    try {
      await updateProjectItem(itemId, editItemDraft)
      await refreshWorkspace()
      setEditingItemId(null)
      showSuccess('แก้ไขรายการวัสดุแล้ว', 'อัปเดตข้อมูลรายการวัสดุเรียบร้อยแล้ว')
    } catch (err) {
      showError(err instanceof Error ? err.message : 'แก้ไขรายการวัสดุไม่สำเร็จ')
    } finally {
      setBusy(false)
    }
  }

  function confirmDeleteItem(item: ProjectItemBalance) {
    setAlert({
      open: true,
      type: 'confirm',
      title: 'ยืนยันการลบรายการวัสดุ',
      message: `ต้องการลบรายการ "${item.name}" ใช่หรือไม่?`,
      confirmTone: 'danger',
      confirmLabel: 'ลบรายการ',
      onConfirm: async () => {
        setBusy(true)
        try {
          await deleteProjectItem(item.id)
          await refreshWorkspace()
          showSuccess('ลบรายการวัสดุแล้ว', `ลบ "${item.name}" เรียบร้อยแล้ว`)
        } catch (err) {
          showError(err instanceof Error ? err.message : 'ลบรายการวัสดุไม่สำเร็จ')
        } finally {
          setBusy(false)
        }
      },
    })
  }

  // ── Approval create / edit / delete handlers ──
  function openCreateApprovalModal(project: SchoolProject) {
    const summary = summaryMap.get(project.id)
    if (!summary || summary.items.length === 0) {
      showError('โครงการนี้ยังไม่มีรายการวัสดุ กรุณาเพิ่มรายการวัสดุในแท็บ "จัดการวัสดุ" ก่อนขออนุมัติ')
      setSelectedProjectId(project.id)
      setActiveTab('materials')
      return
    }
    const availableRows: ApprovalFormRow[] = summary.items
      .filter(item => (item.is_lump_sum ? item.remaining_amount > 0.01 : (item.remaining_qty || 0) > 0.0001))
      .map(item => ({
        item,
        selected: false,
        qty: item.is_lump_sum ? '' : String(item.remaining_qty ?? 0),
        amount: item.is_lump_sum ? String(item.remaining_amount) : '',
      }))

    if (availableRows.length === 0) {
      showError('รายการวัสดุทั้งหมดของโครงการนี้ถูกขออนุมัติเบิกจ่ายครบแล้ว')
      return
    }

    setEditingApproval(null)
    setApprovalProject(project)
    setApprovalRows(availableRows)
    setApprovalForm({
      approval_date: todayIso(),
      with_plan: false,
      plan_detail: '',
      estimator_1: data.settings.price_estimator_1 || '',
      estimator_2: data.settings.price_estimator_2 || '',
      handler_name: project.handler_name || data.currentUser.fullName,
      request_id: createRequestId(),
    })
    setApprovalModalOpen(true)
  }

  function openEditApprovalModal(approval: SchoolProjectApproval) {
    const project = projectById.get(approval.project_id)
    if (!project) return
    const summary = summaryMap.get(project.id)
    if (!summary) return

    const snapByItemId = new Map(
      approval.items_snapshot.filter(s => s.item_id).map(s => [s.item_id!, s]),
    )

    const rows: ApprovalFormRow[] = summary.items.map(item => {
      const snap = snapByItemId.get(item.id)
      // Available max = remaining + what this wave already holds
      const maxQty = item.is_lump_sum
        ? null
        : roundCurrency((item.remaining_qty || 0) + Number(snap?.qty || 0))
      const maxAmount = roundCurrency(item.remaining_amount + Number(snap?.total_amount || 0))

      return {
        item: {
          ...item,
          remaining_qty: maxQty,
          remaining_amount: maxAmount,
        },
        selected: Boolean(snap),
        qty: snap?.qty !== null && snap?.qty !== undefined ? String(snap.qty) : item.is_lump_sum ? '' : String(maxQty ?? 0),
        amount: snap ? String(snap.total_amount) : item.is_lump_sum ? String(maxAmount) : '',
      }
    }).filter(r => r.selected || (r.item.is_lump_sum ? r.item.remaining_amount > 0.01 : (r.item.remaining_qty || 0) > 0.0001))

    setEditingApproval(approval)
    setApprovalProject(project)
    setApprovalRows(rows)
    setApprovalForm({
      approval_date: approval.approval_date || todayIso(),
      with_plan: approval.with_plan,
      plan_detail: approval.plan_detail || '',
      estimator_1: approval.estimator_1 || data.settings.price_estimator_1 || '',
      estimator_2: approval.estimator_2 || data.settings.price_estimator_2 || '',
      handler_name: approval.handler_name || project.handler_name || '',
      request_id: approval.request_id || '',
    })
    setApprovalModalOpen(true)
  }

  const approvalDraftTotal = useMemo(() => {
    let sum = 0
    for (const row of approvalRows) {
      if (!row.selected) continue
      if (row.item.is_lump_sum) {
        const amt = Number(row.amount)
        if (Number.isFinite(amt) && amt > 0) sum = roundCurrency(sum + amt)
      } else {
        const qty = Number(row.qty)
        const unitPrice = row.item.unit_price !== null
          ? row.item.unit_price
          : row.item.qty && row.item.qty > 0
            ? roundCurrency(row.item.total_amount / row.item.qty)
            : 0
        if (Number.isFinite(qty) && qty > 0) sum = roundCurrency(sum + qty * unitPrice)
      }
    }
    return sum
  }, [approvalRows])

  async function handleSubmitApproval(e: React.FormEvent) {
    e.preventDefault()
    if (!approvalProject) return
    const selectedItems = approvalRows
      .filter(r => r.selected)
      .map(r => ({
        item_id: r.item.id,
        qty: r.item.is_lump_sum ? null : Number(r.qty || 0),
        total_amount: r.item.is_lump_sum ? Number(r.amount || 0) : null,
      }))

    if (selectedItems.length === 0) {
      showError('กรุณาเลือกรายการที่ต้องการขออนุมัติอย่างน้อย 1 รายการ')
      return
    }

    setBusy(true)
    try {
      if (editingApproval) {
        const res = await editProjectApproval(editingApproval.id, {
          approval_date: approvalForm.approval_date,
          with_plan: approvalForm.with_plan,
          plan_detail: approvalForm.plan_detail,
          estimator_1: approvalForm.estimator_1,
          estimator_2: approvalForm.estimator_2,
          handler_name: approvalForm.handler_name,
          items: selectedItems,
        })
        await refreshWorkspace()
        setApprovalModalOpen(false)
        setPrintTarget({ kind: 'approval', project: approvalProject, approval: res.approval })
        showSuccess('แก้ไขคำขออนุมัติแล้ว', `อัปเดตครั้งที่ ${res.approval.wave} เรียบร้อยแล้ว`)
      } else {
        const res = await createProjectApproval({
          project_id: approvalProject.id,
          approval_date: approvalForm.approval_date,
          with_plan: approvalForm.with_plan,
          plan_detail: approvalForm.plan_detail,
          estimator_1: approvalForm.estimator_1,
          estimator_2: approvalForm.estimator_2,
          handler_name: approvalForm.handler_name,
          request_id: approvalForm.request_id,
          items: selectedItems,
        })
        await refreshWorkspace()
        setApprovalModalOpen(false)
        setPrintTarget({ kind: 'approval', project: approvalProject, approval: res.approval })
        showSuccess(
          'บันทึกคำขออนุมัติสำเร็จ',
          `บันทึกครั้งที่ ${res.approval.wave} จำนวน ${formatBaht(res.approval.total_amount)} บาท พร้อมเปิดตัวอย่างเอกสาร A4`,
        )
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : 'บันทึกคำขออนุมัติไม่สำเร็จ')
    } finally {
      setBusy(false)
    }
  }

  function confirmDeleteApproval(approval: SchoolProjectApproval) {
    const project = projectById.get(approval.project_id)
    setAlert({
      open: true,
      type: 'confirm',
      title: 'ยกเลิกคำขออนุมัติและคืนงบประมาณ',
      message: `ต้องการยกเลิกคำขออนุมัติ ครั้งที่ ${approval.wave} (${project?.name || ''}) จำนวน ${formatBaht(approval.total_amount)} บาท และคืนยอดวัสดุ/งบประมาณกลับเข้าโครงการใช่หรือไม่?`,
      confirmTone: 'danger',
      confirmLabel: 'ยกเลิกคำขอนี้',
      onConfirm: async () => {
        setBusy(true)
        try {
          await deleteProjectApproval(approval.id)
          await refreshWorkspace()
          showSuccess('ยกเลิกคำขออนุมัติแล้ว', 'คืนงบประมาณและจัดลำดับครั้งที่ขออนุมัติใหม่เรียบร้อยแล้ว')
        } catch (err) {
          showError(err instanceof Error ? err.message : 'ยกเลิกคำขออนุมัติไม่สำเร็จ')
        } finally {
          setBusy(false)
        }
      },
    })
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await saveProjectSettings(settingsForm)
      await refreshWorkspace()
      showSuccess('บันทึกตั้งค่าโครงการแล้ว', 'อัปเดตรายชื่อผู้ลงนามและปีงบประมาณเรียบร้อยแล้ว')
    } catch (err) {
      showError(err instanceof Error ? err.message : 'บันทึกตั้งค่าไม่สำเร็จ')
    } finally {
      setBusy(false)
    }
  }

  // ── Migration guard banner ──
  if (data.migrationMissing) {
    return (
      <div className="page-stack">
        <div className="page-header">
          <div>
            <h1 className="page-title">ระบบบริหารโครงการและงบประมาณ</h1>
            <p className="page-subtitle">วางแผนโครงการ จัดการวัสดุ ขออนุมัติเบิกจ่าย และออกบันทึกข้อความ A4</p>
          </div>
        </div>
        <div className="data-card" style={{ padding: 24 }}>
          <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>ยังไม่ได้ติดตั้งตารางฐานข้อมูลโมดูลบริหารโครงการ</h2>
          <p style={{ margin: '0 0 12px', color: '#475569' }}>
            กรุณารันไฟล์ SQL Migration <code>supabase/migrations/121_school_projects.sql</code> ใน Supabase SQL Editor จากนั้นรีเฟรชหน้านี้เพื่อเริ่มใช้งาน
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="page-stack">
      {/* Page Header */}
      <div className="page-header">
        <div>
          <h1 className="page-title">บริหารโครงการและงบประมาณ</h1>
          <p className="page-subtitle">
            {data.school.name} · ปีงบประมาณ {data.settings.fiscal_year}
            {!data.canManageAll && ' · แสดงเฉพาะโครงการที่คุณรับผิดชอบ'}
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button type="button" className="btn btn-primary" onClick={openCreateProjectModal}>
            + เพิ่มโครงการใหม่
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="proj-tabs" role="tablist" aria-label="เมนูบริหารโครงการ">
        {(
          [
            { id: 'overview', label: 'ภาพรวม' },
            { id: 'projects', label: 'โครงการ', count: yearProjects.length },
            { id: 'materials', label: 'จัดการวัสดุ', count: data.items.length },
            { id: 'approvals', label: 'ประวัติขออนุมัติ', count: data.approvals.length },
            { id: 'transactions', label: 'ประวัติเบิกจ่าย', count: data.transactions.length },
            ...(data.canEditSettings ? [{ id: 'settings' as const, label: 'ตั้งค่าผู้ลงนาม' }] : []),
          ] as Array<{ id: TabId; label: string; count?: number }>
        ).map(tab => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`proj-tab ${activeTab === tab.id ? 'is-active' : ''}`}
            onClick={() => setActiveTab(tab.id)}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && <span className="proj-tab-count">{tab.count}</span>}
          </button>
        ))}
      </div>

      {/* ── TAB 1: OVERVIEW ── */}
      {activeTab === 'overview' && (
        <>
          <div className="control-card" style={{ padding: 16 }}>
            <div className="proj-filter-row">
              <div className="proj-filter-field" style={{ maxWidth: 220 }}>
                <label className="form-label" htmlFor="proj-overview-year">ปีงบประมาณ</label>
                <select
                  id="proj-overview-year"
                  className="form-input"
                  value={fiscalYearFilter}
                  onChange={e => setFiscalYearFilter(e.target.value)}
                >
                  <option value="all">ทุกปีงบประมาณ</option>
                  {fiscalYears.map(y => (
                    <option key={y} value={y}>ปีงบประมาณ {y}</option>
                  ))}
                </select>
              </div>
              <div style={{ marginLeft: 'auto', fontSize: 13, color: '#64748b' }}>
                อัตราการเบิกจ่ายรวม: <strong style={{ color: '#0f172a' }}>{overviewStats.pct}%</strong>
              </div>
            </div>
          </div>

          <div className="proj-kpi-grid">
            <div className="proj-kpi-card">
              <div className="proj-kpi-label">งบประมาณทั้งหมด</div>
              <div className="proj-kpi-value">{formatBaht(overviewStats.totalBudget)}</div>
              <div className="proj-kpi-sub">บาท ({overviewStats.projectCount} โครงการ)</div>
            </div>
            <div className="proj-kpi-card" data-tone="info">
              <div className="proj-kpi-label">เบิกจ่ายแล้ว</div>
              <div className="proj-kpi-value">{formatBaht(overviewStats.totalSpent)}</div>
              <div className="proj-kpi-sub">คิดเป็น {overviewStats.pct}% ของงบทั้งหมด</div>
            </div>
            <div className="proj-kpi-card" data-tone="success">
              <div className="proj-kpi-label">งบประมาณคงเหลือ</div>
              <div className="proj-kpi-value">{formatBaht(overviewStats.totalRemaining)}</div>
              <div className="proj-kpi-sub">พร้อมขออนุมัติเบิกจ่าย</div>
            </div>
            <div className="proj-kpi-card" data-tone="neutral">
              <div className="proj-kpi-label">คำขออนุมัติทั้งหมด</div>
              <div className="proj-kpi-value">{data.approvals.length}</div>
              <div className="proj-kpi-sub">{data.transactions.length} รายการเบิกจ่าย</div>
            </div>
          </div>

          <div className="proj-two-col">
            <section className="data-card" style={{ padding: 20 }}>
              <h2 className="section-title" style={{ marginTop: 0 }}>สรุปงบประมาณแยกตามกลุ่มบริหาร</h2>
              {overviewStats.byDept.map(d => {
                const pct = d.budget > 0 ? Math.min(100, Math.round((d.spent / d.budget) * 1000) / 10) : 0
                return (
                  <div key={d.group} className="proj-dept-row">
                    <div className="proj-dept-head">
                      <strong>{d.group} <span style={{ color: '#64748b', fontWeight: 500 }}>({d.count} โครงการ)</span></strong>
                      <span className="proj-num">
                        {formatBaht(d.spent)} / {formatBaht(d.budget)} บาท ({pct}%)
                      </span>
                    </div>
                    <div className="proj-progress-track">
                      <div
                        className={`proj-progress-fill ${pct >= 100 ? 'is-done' : ''}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </section>

            <section className="data-card" style={{ padding: 20 }}>
              <h2 className="section-title" style={{ marginTop: 0 }}>โครงการใกล้ถึงกำหนด (14 วันข้างหน้า)</h2>
              {overviewStats.upcoming.length === 0 ? (
                <p style={{ color: '#64748b', fontSize: 14, margin: 0 }}>
                  ไม่มีโครงการที่ครบกำหนดดำเนินการภายใน 14 วันข้างหน้า
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {overviewStats.upcoming.map(p => (
                    <div
                      key={p.id}
                      style={{
                        padding: 12,
                        borderRadius: 12,
                        border: '1px solid #e2e8f0',
                        background: '#f8fafc',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 10,
                        alignItems: 'center',
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: 14 }}>{p.name}</strong>
                        <div style={{ fontSize: 12, color: '#64748b' }}>
                          {p.department_group} · กำหนด {formatThaiDate(p.planned_date)}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => openCreateApprovalModal(p)}
                      >
                        ขออนุมัติ
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="data-card" style={{ padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 className="section-title" style={{ margin: 0 }}>การขออนุมัติล่าสุด</h2>
              {data.approvals.length > 0 && (
                <button type="button" className="btn btn-secondary" onClick={() => setActiveTab('approvals')}>
                  ดูทั้งหมด
                </button>
              )}
            </div>
            {data.approvals.length === 0 ? (
              <p style={{ color: '#64748b', margin: 0 }}>ยังไม่มีประวัติการขออนุมัติโครงการ</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="thai-table">
                  <thead>
                    <tr>
                      <th>วันที่</th>
                      <th>โครงการ</th>
                      <th style={{ textAlign: 'center' }}>ครั้งที่</th>
                      <th>ผู้ขออนุมัติ</th>
                      <th className="proj-num">จำนวนเงิน (บาท)</th>
                      <th style={{ textAlign: 'right' }}>เอกสาร</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.approvals.slice(0, 6).map(a => {
                      const proj = projectById.get(a.project_id)
                      return (
                        <tr key={a.id}>
                          <td>{formatThaiDate(a.approval_date)}</td>
                          <td><strong>{proj?.name || '-'}</strong></td>
                          <td style={{ textAlign: 'center' }}>ครั้งที่ {a.wave}</td>
                          <td>{a.handler_name || '-'}</td>
                          <td className="proj-num"><strong>{formatBaht(a.total_amount)}</strong></td>
                          <td style={{ textAlign: 'right' }}>
                            {proj && (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() => setPrintTarget({ kind: 'approval', project: proj, approval: a })}
                              >
                                พิมพ์ A4
                              </button>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* ── TAB 2: PROJECTS ── */}
      {activeTab === 'projects' && (
        <>
          <div className="control-card" style={{ padding: 16 }}>
            <div className="proj-filter-row">
              <div className="proj-filter-field">
                <label className="form-label" htmlFor="proj-search">ค้นหาชื่อโครงการ / ผู้รับผิดชอบ</label>
                <input
                  id="proj-search"
                  className="form-input"
                  placeholder="พิมพ์ชื่อโครงการหรือชื่อครู..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                />
              </div>
              <div className="proj-filter-field" style={{ maxWidth: 180 }}>
                <label className="form-label" htmlFor="proj-year-filter">ปีงบประมาณ</label>
                <select
                  id="proj-year-filter"
                  className="form-input"
                  value={fiscalYearFilter}
                  onChange={e => setFiscalYearFilter(e.target.value)}
                >
                  <option value="all">ทุกปี</option>
                  {fiscalYears.map(y => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
              <div className="proj-filter-field" style={{ maxWidth: 200 }}>
                <label className="form-label" htmlFor="proj-dept-filter">กลุ่มบริหาร</label>
                <select
                  id="proj-dept-filter"
                  className="form-input"
                  value={deptFilter}
                  onChange={e => setDeptFilter(e.target.value)}
                >
                  <option value="all">ทุกกลุ่มบริหาร</option>
                  {PROJECT_DEPARTMENT_GROUPS.map(g => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div className="proj-filter-field" style={{ maxWidth: 170 }}>
                <label className="form-label" htmlFor="proj-status-filter">สถานะ</label>
                <select
                  id="proj-status-filter"
                  className="form-input"
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value)}
                >
                  <option value="all">ทุกสถานะ</option>
                  {PROJECT_STATUSES.map(st => <option key={st} value={st}>{st}</option>)}
                </select>
              </div>
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            <div className="data-card" style={{ padding: 32, textAlign: 'center' }}>
              <p style={{ margin: '0 0 12px', color: '#64748b' }}>ยังไม่พบโครงการตามเงื่อนไขที่เลือก</p>
              <button type="button" className="btn btn-primary" onClick={openCreateProjectModal}>
                + สร้างโครงการแรก
              </button>
            </div>
          ) : (
            <div className="proj-card-grid">
              {filteredProjects.map(project => {
                const summary = summaryMap.get(project.id)
                const spent = summary?.spent || 0
                const remaining = summary?.remaining ?? project.budget
                const pct = summary?.progress_pct || 0
                return (
                  <article key={project.id} className="proj-card">
                    <div className="proj-card-head">
                      <h3 className="proj-card-title">{project.name}</h3>
                      <span className={statusBadgeClass(project.status)}>{project.status}</span>
                    </div>

                    <div className="proj-card-meta">
                      <span>กลุ่ม: <strong>{project.department_group}</strong></span>
                      <span>ปีงบ: {project.fiscal_year}</span>
                      <span>ผู้รับผิดชอบ: {project.handler_name || '-'}</span>
                      {project.planned_date && <span>กำหนด: {formatThaiDate(project.planned_date)}</span>}
                    </div>

                    <div className="proj-card-amounts">
                      <div>
                        <small>งบประมาณ</small>
                        <strong>{formatBaht(project.budget)}</strong>
                      </div>
                      <div>
                        <small>เบิกจ่ายแล้ว</small>
                        <strong style={{ color: '#1d4ed8' }}>{formatBaht(spent)}</strong>
                      </div>
                      <div>
                        <small>คงเหลือ</small>
                        <strong style={{ color: remaining <= 0 ? '#0f766e' : '#0f172a' }}>{formatBaht(remaining)}</strong>
                      </div>
                    </div>

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#64748b', marginBottom: 4 }}>
                        <span>วัสดุ {summary?.item_count || 0} รายการ · ขออนุมัติ {summary?.approval_count || 0} ครั้ง</span>
                        <strong>{pct}%</strong>
                      </div>
                      <div className="proj-progress-track">
                        <div className={`proj-progress-fill ${pct >= 100 ? 'is-done' : ''}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>

                    <div className="proj-card-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => openCreateApprovalModal(project)}
                      >
                        ขออนุมัติเบิกจ่าย
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          setSelectedProjectId(project.id)
                          setActiveTab('materials')
                        }}
                      >
                        จัดการวัสดุ
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => setPrintTarget({ kind: 'report', project })}
                      >
                        รายงานสรุป A4
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => openEditProjectModal(project)}
                      >
                        แก้ไข
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger"
                        onClick={() => confirmDeleteProject(project)}
                      >
                        ลบ
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </>
      )}

      {/* ── TAB 3: MATERIALS (Excel-like Grid + Multi-row Paste) ── */}
      {activeTab === 'materials' && (
        <>
          <div className="control-card" style={{ padding: 16 }}>
            <div className="proj-filter-row">
              <div className="proj-filter-field" style={{ maxWidth: 420 }}>
                <label className="form-label" htmlFor="proj-material-select">เลือกโครงการที่ต้องการจัดการวัสดุ</label>
                <select
                  id="proj-material-select"
                  className="form-input"
                  value={activeMaterialProject?.id || ''}
                  onChange={e => setSelectedProjectId(e.target.value)}
                >
                  {data.projects.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.department_group} · ปี {p.fiscal_year})
                    </option>
                  ))}
                </select>
              </div>
              {activeMaterialProject && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginLeft: 'auto' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setPasteBoxOpen(prev => !prev)}
                  >
                    {pasteBoxOpen ? 'ปิดช่องวางจาก Excel' : 'วางรายการจาก Excel / Sheets'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => openCreateApprovalModal(activeMaterialProject)}
                  >
                    ขออนุมัติเบิกจ่ายโครงการนี้
                  </button>
                </div>
              )}
            </div>
          </div>

          {!activeMaterialProject ? (
            <div className="data-card" style={{ padding: 28, textAlign: 'center' }}>
              <p style={{ color: '#64748b', margin: 0 }}>กรุณาสร้างโครงการก่อนเพิ่มรายการวัสดุ</p>
            </div>
          ) : (
            <>
              {pasteBoxOpen && (
                <div className="proj-paste-box">
                  <strong>วางรายการวัสดุจาก Excel / Google Sheets (รองรับหลายแถวพร้อมกัน)</strong>
                  <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>
                    รูปแบบคอลัมน์: <code>ชื่อรายการ [Tab] จำนวน [Tab] หน่วย [Tab] ราคาต่อหน่วย [Tab] รวมเงิน</code> หรือแบบเหมาจ่าย <code>ชื่อรายการ [Tab] จำนวนเงิน</code>
                  </p>
                  <textarea
                    className="form-input"
                    rows={5}
                    placeholder={'กระดาษ A4 80 แกรม\t10\tรีม\t125\t1250\nค่าอาหารกลางวันวิทยากร\t3500'}
                    value={pasteText}
                    onChange={e => setPasteText(e.target.value)}
                  />
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                    <button type="button" className="btn btn-secondary" onClick={() => setPasteBoxOpen(false)}>
                      ยกเลิก
                    </button>
                    <button type="button" className="btn btn-primary" onClick={handleParseClipboard}>
                      แปลงลงตารางด้านล่าง
                    </button>
                  </div>
                </div>
              )}

              {/* Existing project items */}
              <section className="data-card" style={{ padding: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
                  <h2 className="section-title" style={{ margin: 0 }}>
                    รายการวัสดุของโครงการ ({activeMaterialSummary?.items.length || 0} รายการ)
                  </h2>
                  <div style={{ fontSize: 13, color: '#475569' }}>
                    งบโครงการ: <strong>{formatBaht(activeMaterialProject.budget)}</strong> บาท ·
                    คงเหลือ: <strong style={{ color: '#0f766e' }}>{formatBaht(activeMaterialSummary?.remaining ?? activeMaterialProject.budget)}</strong> บาท
                  </div>
                </div>

                {!activeMaterialSummary || activeMaterialSummary.items.length === 0 ? (
                  <p style={{ color: '#64748b', margin: 0 }}>ยังไม่มีรายการวัสดุ เพิ่มรายการใหม่ในตารางด้านล่างได้เลย</p>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table className="thai-table">
                      <thead>
                        <tr>
                          <th style={{ width: 46, textAlign: 'center' }}>#</th>
                          <th>ชื่อรายการวัสดุ / ค่าใช้จ่าย</th>
                          <th className="proj-num">จำนวนตั้งไว้</th>
                          <th>หน่วย</th>
                          <th className="proj-num">ราคา/หน่วย</th>
                          <th className="proj-num">วงเงินรวม</th>
                          <th className="proj-num">เบิกแล้ว</th>
                          <th className="proj-num">คงเหลือ</th>
                          <th style={{ textAlign: 'right' }}>จัดการ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeMaterialSummary.items.map((item, idx) => {
                          const isEditing = editingItemId === item.id
                          if (isEditing) {
                            return (
                              <tr key={item.id}>
                                <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                                <td>
                                  <input
                                    className="form-input"
                                    value={editItemDraft.name}
                                    onChange={e => setEditItemDraft(d => ({ ...d, name: e.target.value }))}
                                  />
                                </td>
                                <td>
                                  <input
                                    className="form-input"
                                    type="number"
                                    step="any"
                                    min="0"
                                    placeholder="เหมาจ่าย"
                                    value={editItemDraft.qty}
                                    onChange={e => {
                                      const qty = e.target.value
                                      setEditItemDraft(d => {
                                        const q = Number(qty), p = Number(d.unit_price)
                                        return {
                                          ...d,
                                          qty,
                                          total_amount: qty !== '' && d.unit_price !== '' && Number.isFinite(q * p) ? String(roundCurrency(q * p)) : d.total_amount,
                                        }
                                      })
                                    }}
                                  />
                                </td>
                                <td>
                                  <input
                                    className="form-input"
                                    value={editItemDraft.unit}
                                    onChange={e => setEditItemDraft(d => ({ ...d, unit: e.target.value }))}
                                  />
                                </td>
                                <td>
                                  <input
                                    className="form-input"
                                    type="number"
                                    step="any"
                                    min="0"
                                    value={editItemDraft.unit_price}
                                    onChange={e => {
                                      const unit_price = e.target.value
                                      setEditItemDraft(d => {
                                        const q = Number(d.qty), p = Number(unit_price)
                                        return {
                                          ...d,
                                          unit_price,
                                          total_amount: d.qty !== '' && unit_price !== '' && Number.isFinite(q * p) ? String(roundCurrency(q * p)) : d.total_amount,
                                        }
                                      })
                                    }}
                                  />
                                </td>
                                <td>
                                  <input
                                    className="form-input"
                                    type="number"
                                    step="any"
                                    min="0"
                                    value={editItemDraft.total_amount}
                                    onChange={e => setEditItemDraft(d => ({ ...d, total_amount: e.target.value }))}
                                  />
                                </td>
                                <td colSpan={2} style={{ fontSize: 12, color: '#64748b' }}>
                                  เบิกแล้ว {formatBaht(item.disbursed_amount)} บ.
                                </td>
                                <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                  <LoadingButton
                                    loading={busy}
                                    className="btn btn-primary"
                                    onClick={() => handleSaveEditItem(item.id)}
                                    style={{ marginRight: 6 }}
                                  >
                                    บันทึก
                                  </LoadingButton>
                                  <button type="button" className="btn btn-secondary" onClick={() => setEditingItemId(null)}>
                                    ยกเลิก
                                  </button>
                                </td>
                              </tr>
                            )
                          }
                          return (
                            <tr key={item.id}>
                              <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                              <td><strong>{item.name}</strong></td>
                              <td className="proj-num">{item.is_lump_sum ? 'เหมาจ่าย' : formatQty(item.qty)}</td>
                              <td>{item.unit || (item.is_lump_sum ? 'เหมาจ่าย' : '-')}</td>
                              <td className="proj-num">{item.unit_price !== null ? formatBaht(item.unit_price) : '-'}</td>
                              <td className="proj-num"><strong>{formatBaht(item.total_amount)}</strong></td>
                              <td className="proj-num">
                                {item.is_lump_sum
                                  ? `${formatBaht(item.disbursed_amount)} บ.`
                                  : `${formatQty(item.disbursed_qty)} ${item.unit}`}
                              </td>
                              <td className="proj-num" style={{ color: item.remaining_amount <= 0 ? '#0f766e' : '#0f172a', fontWeight: 700 }}>
                                {item.is_lump_sum
                                  ? `${formatBaht(item.remaining_amount)} บ.`
                                  : `${formatQty(item.remaining_qty)} ${item.unit}`}
                              </td>
                              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ marginRight: 6 }}
                                  onClick={() => startEditItem(item)}
                                >
                                  แก้
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-danger"
                                  disabled={item.disbursed_amount > 0}
                                  title={item.disbursed_amount > 0 ? 'มีการเบิกจ่ายแล้ว ไม่สามารถลบได้' : 'ลบรายการ'}
                                  onClick={() => confirmDeleteItem(item)}
                                >
                                  ลบ
                                </button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Batch Add Excel-like Grid */}
              <section className="data-card" style={{ padding: 20 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
                  <h2 className="section-title" style={{ margin: 0 }}>เพิ่มรายการวัสดุใหม่ (แบบตารางต่อเนื่อง)</h2>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setBatchRows(prev => [...prev, emptyDraftRow()])}
                  >
                    + เพิ่มแถว
                  </button>
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table className="thai-table">
                    <thead>
                      <tr>
                        <th>ชื่อรายการวัสดุ / ค่าใช้จ่าย</th>
                        <th style={{ width: 110 }}>จำนวน (เว้นว่าง=เหมาจ่าย)</th>
                        <th style={{ width: 110 }}>หน่วย</th>
                        <th style={{ width: 130 }}>ราคาต่อหน่วย</th>
                        <th style={{ width: 140 }}>รวมเป็นเงิน (บาท)</th>
                        <th style={{ width: 70 }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {batchRows.map(row => (
                        <tr key={row.key}>
                          <td>
                            <input
                              className="form-input"
                              placeholder="เช่น กระดาษ A4 หรือ ค่าอาหารกลางวัน"
                              value={row.name}
                              onChange={e => updateDraftRow(batchRows, setBatchRows, row.key, 'name', e.target.value)}
                            />
                          </td>
                          <td>
                            <input
                              className="form-input"
                              type="number"
                              step="any"
                              min="0"
                              placeholder="จำนวน"
                              value={row.qty}
                              onChange={e => updateDraftRow(batchRows, setBatchRows, row.key, 'qty', e.target.value)}
                            />
                          </td>
                          <td>
                            <input
                              className="form-input"
                              placeholder="รีม / ชุด"
                              value={row.unit}
                              onChange={e => updateDraftRow(batchRows, setBatchRows, row.key, 'unit', e.target.value)}
                            />
                          </td>
                          <td>
                            <input
                              className="form-input"
                              type="number"
                              step="any"
                              min="0"
                              placeholder="0.00"
                              value={row.unit_price}
                              onChange={e => updateDraftRow(batchRows, setBatchRows, row.key, 'unit_price', e.target.value)}
                            />
                          </td>
                          <td>
                            <input
                              className="form-input"
                              type="number"
                              step="any"
                              min="0"
                              placeholder="0.00"
                              value={row.total_amount}
                              onChange={e => updateDraftRow(batchRows, setBatchRows, row.key, 'total_amount', e.target.value)}
                            />
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => setBatchRows(prev => (prev.length > 1 ? prev.filter(r => r.key !== row.key) : [emptyDraftRow()]))}
                            >
                              ×
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14, gap: 10 }}>
                  <LoadingButton
                    loading={busy}
                    className="btn btn-primary"
                    onClick={handleSaveBatchItems}
                  >
                    บันทึกรายการวัสดุทั้งหมด
                  </LoadingButton>
                </div>
              </section>
            </>
          )}
        </>
      )}

      {/* ── TAB 4: APPROVAL HISTORY ── */}
      {activeTab === 'approvals' && (
        <>
          <div className="control-card" style={{ padding: 16 }}>
            <div className="proj-filter-row">
              <div className="proj-filter-field" style={{ maxWidth: 380 }}>
                <label className="form-label" htmlFor="proj-approval-filter">กรองตามโครงการ</label>
                <select
                  id="proj-approval-filter"
                  className="form-input"
                  value={historyProjectFilter}
                  onChange={e => setHistoryProjectFilter(e.target.value)}
                >
                  <option value="all">ทุกโครงการ</option>
                  {data.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            </div>
          </div>

          <section className="data-card" style={{ padding: 20 }}>
            {filteredApprovals.length === 0 ? (
              <p style={{ color: '#64748b', margin: 0 }}>ยังไม่มีประวัติการขออนุมัติ</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="thai-table">
                  <thead>
                    <tr>
                      <th>วันที่ขออนุมัติ</th>
                      <th>โครงการ</th>
                      <th style={{ textAlign: 'center' }}>ครั้งที่</th>
                      <th>ผู้ขออนุมัติ</th>
                      <th style={{ textAlign: 'center' }}>จำนวนรายการ</th>
                      <th className="proj-num">ยอดขออนุมัติ (บาท)</th>
                      <th style={{ textAlign: 'right' }}>จัดการ / พิมพ์เอกสาร</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredApprovals.map(a => {
                      const proj = projectById.get(a.project_id)
                      return (
                        <tr key={a.id}>
                          <td>{formatThaiDate(a.approval_date)}</td>
                          <td>
                            <strong>{proj?.name || '-'}</strong>
                            {a.with_plan && <div style={{ fontSize: 12, color: '#64748b' }}>แนบแผนการดำเนินงาน</div>}
                          </td>
                          <td style={{ textAlign: 'center' }}>ครั้งที่ {a.wave}</td>
                          <td>{a.handler_name || '-'}</td>
                          <td style={{ textAlign: 'center' }}>{a.items_snapshot.length} รายการ</td>
                          <td className="proj-num"><strong>{formatBaht(a.total_amount)}</strong></td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {proj && (
                              <button
                                type="button"
                                className="btn btn-primary"
                                style={{ marginRight: 6 }}
                                onClick={() => setPrintTarget({ kind: 'approval', project: proj, approval: a })}
                              >
                                พิมพ์บันทึกข้อความ A4
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ marginRight: 6 }}
                              onClick={() => openEditApprovalModal(a)}
                            >
                              แก้ไข
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger"
                              onClick={() => confirmDeleteApproval(a)}
                            >
                              ยกเลิก
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* ── TAB 5: TRANSACTIONS LEDGER ── */}
      {activeTab === 'transactions' && (
        <>
          <div className="control-card" style={{ padding: 16 }}>
            <div className="proj-filter-row">
              <div className="proj-filter-field" style={{ maxWidth: 340 }}>
                <label className="form-label" htmlFor="proj-tx-filter">กรองตามโครงการ</label>
                <select
                  id="proj-tx-filter"
                  className="form-input"
                  value={historyProjectFilter}
                  onChange={e => setHistoryProjectFilter(e.target.value)}
                >
                  <option value="all">ทุกโครงการ</option>
                  {data.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div className="proj-filter-field">
                <label className="form-label" htmlFor="proj-tx-search">ค้นหารายการวัสดุ</label>
                <input
                  id="proj-tx-search"
                  className="form-input"
                  placeholder="พิมพ์ชื่อวัสดุหรือโครงการ..."
                  value={txSearch}
                  onChange={e => setTxSearch(e.target.value)}
                />
              </div>
            </div>
          </div>

          <section className="data-card" style={{ padding: 20 }}>
            {filteredTransactions.length === 0 ? (
              <p style={{ color: '#64748b', margin: 0 }}>ยังไม่มีรายการเบิกจ่าย</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="thai-table">
                  <thead>
                    <tr>
                      <th>วันที่</th>
                      <th>โครงการ</th>
                      <th style={{ textAlign: 'center' }}>ครั้งที่</th>
                      <th>รายการวัสดุ / ค่าใช้จ่าย</th>
                      <th className="proj-num">จำนวน</th>
                      <th>หน่วย</th>
                      <th className="proj-num">ราคา/หน่วย</th>
                      <th className="proj-num">จำนวนเงิน (บาท)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTransactions.map(tx => (
                      <tr key={tx.id}>
                        <td>{formatThaiDate(tx.tx_date)}</td>
                        <td>{projectById.get(tx.project_id)?.name || '-'}</td>
                        <td style={{ textAlign: 'center' }}>{tx.wave}</td>
                        <td><strong>{tx.item_name}</strong></td>
                        <td className="proj-num">{tx.qty !== null && tx.qty > 0 ? formatQty(tx.qty) : '-'}</td>
                        <td>{tx.unit || '-'}</td>
                        <td className="proj-num">{tx.unit_price !== null ? formatBaht(tx.unit_price) : '-'}</td>
                        <td className="proj-num"><strong>{formatBaht(tx.total_amount)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'right', fontWeight: 700 }}>
                        รวมเบิกจ่ายที่แสดง ({filteredTransactions.length} รายการ)
                      </td>
                      <td className="proj-num" style={{ fontWeight: 800 }}>
                        {formatBaht(filteredTransactions.reduce((s, tx) => s + tx.total_amount, 0))}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* ── TAB 6: SETTINGS ── */}
      {activeTab === 'settings' && data.canEditSettings && (
        <form className="data-card" style={{ padding: 24 }} onSubmit={handleSaveSettings}>
          <h2 className="section-title" style={{ marginTop: 0 }}>ตั้งค่าปีงบประมาณและผู้ลงนามเอกสารโครงการ</h2>
          <p style={{ margin: '0 0 18px', fontSize: 14, color: '#64748b' }}>
            ชื่อโรงเรียน (<strong>{data.school.name}</strong>) และชื่อผู้อำนวยการ (<strong>{data.school.director_name || 'ยังไม่ระบุ'}</strong>) เชื่อมจากเมนู &ldquo;ข้อมูลโรงเรียน&rdquo; โดยอัตโนมัติ
          </p>

          <datalist id="proj-staff-datalist">
            {data.staff.map(s => <option key={s.id} value={s.full_name} />)}
          </datalist>

          <div className="proj-form-grid">
            <div>
              <label className="form-label" htmlFor="set-fiscal-year">ปีงบประมาณปัจจุบัน</label>
              <input
                id="set-fiscal-year"
                className="form-input"
                value={settingsForm.fiscal_year}
                onChange={e => setSettingsForm(s => ({ ...s, fiscal_year: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label" htmlFor="set-planning">หัวหน้างานแผนงานและงบประมาณ</label>
              <input
                id="set-planning"
                className="form-input"
                list="proj-staff-datalist"
                value={settingsForm.planning_head}
                onChange={e => setSettingsForm(s => ({ ...s, planning_head: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label" htmlFor="set-finance">เจ้าหน้าที่การเงิน</label>
              <input
                id="set-finance"
                className="form-input"
                list="proj-staff-datalist"
                value={settingsForm.finance_name}
                onChange={e => setSettingsForm(s => ({ ...s, finance_name: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label" htmlFor="set-purchasing">เจ้าหน้าที่พัสดุ</label>
              <input
                id="set-purchasing"
                className="form-input"
                list="proj-staff-datalist"
                value={settingsForm.purchasing_name}
                onChange={e => setSettingsForm(s => ({ ...s, purchasing_name: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label" htmlFor="set-head-academic">หัวหน้ากลุ่มบริหารวิชาการ</label>
              <input
                id="set-head-academic"
                className="form-input"
                list="proj-staff-datalist"
                value={settingsForm.head_academic}
                onChange={e => setSettingsForm(s => ({ ...s, head_academic: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label" htmlFor="set-head-general">หัวหน้ากลุ่มบริหารทั่วไป</label>
              <input
                id="set-head-general"
                className="form-input"
                list="proj-staff-datalist"
                value={settingsForm.head_general}
                onChange={e => setSettingsForm(s => ({ ...s, head_general: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label" htmlFor="set-head-budget">หัวหน้ากลุ่มบริหารงบประมาณ</label>
              <input
                id="set-head-budget"
                className="form-input"
                list="proj-staff-datalist"
                value={settingsForm.head_budget}
                onChange={e => setSettingsForm(s => ({ ...s, head_budget: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label" htmlFor="set-head-personnel">หัวหน้ากลุ่มบริหารงานบุคคล</label>
              <input
                id="set-head-personnel"
                className="form-input"
                list="proj-staff-datalist"
                value={settingsForm.head_personnel}
                onChange={e => setSettingsForm(s => ({ ...s, head_personnel: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label" htmlFor="set-est-1">ผู้ประมาณราคาคนที่ 1 (ค่าเริ่มต้น)</label>
              <input
                id="set-est-1"
                className="form-input"
                list="proj-staff-datalist"
                value={settingsForm.price_estimator_1}
                onChange={e => setSettingsForm(s => ({ ...s, price_estimator_1: e.target.value }))}
              />
            </div>
            <div>
              <label className="form-label" htmlFor="set-est-2">ผู้ประมาณราคาคนที่ 2 (ค่าเริ่มต้น)</label>
              <input
                id="set-est-2"
                className="form-input"
                list="proj-staff-datalist"
                value={settingsForm.price_estimator_2}
                onChange={e => setSettingsForm(s => ({ ...s, price_estimator_2: e.target.value }))}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 20 }}>
            <LoadingButton type="submit" loading={busy} className="btn btn-primary">
              บันทึกตั้งค่าโครงการ
            </LoadingButton>
          </div>
        </form>
      )}

      {/* ── CREATE / EDIT PROJECT MODAL ── */}
      {projectModalOpen && (
        <div className="proj-modal-backdrop" role="dialog" aria-modal="true" aria-label="ข้อมูลโครงการ">
          <form className="proj-modal" onSubmit={handleSaveProject}>
            <div className="proj-modal-head">
              <h2>{editingProjectId ? 'แก้ไขข้อมูลโครงการ' : 'เพิ่มโครงการใหม่'}</h2>
              <button type="button" className="btn btn-secondary" onClick={() => setProjectModalOpen(false)}>
                ปิด
              </button>
            </div>

            <div className="proj-modal-body">
              <div className="proj-form-grid">
                <div className="proj-form-full">
                  <label className="form-label" htmlFor="pf-name">ชื่อโครงการ *</label>
                  <input
                    id="pf-name"
                    className="form-input"
                    required
                    placeholder="เช่น โครงการพัฒนาทักษะการอ่านออกเขียนได้"
                    value={projectForm.name}
                    onChange={e => setProjectForm(f => ({ ...f, name: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="form-label" htmlFor="pf-dept">กลุ่มบริหาร *</label>
                  <select
                    id="pf-dept"
                    className="form-input"
                    value={projectForm.department_group}
                    onChange={e => setProjectForm(f => ({ ...f, department_group: e.target.value as ProjectDepartmentGroup }))}
                  >
                    {PROJECT_DEPARTMENT_GROUPS.map(g => <option key={g} value={g}>{g}</option>)}
                  </select>
                </div>
                <div>
                  <label className="form-label" htmlFor="pf-budget">งบประมาณได้รับ (บาท) *</label>
                  <input
                    id="pf-budget"
                    className="form-input"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={projectForm.budget}
                    onChange={e => setProjectForm(f => ({ ...f, budget: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="form-label" htmlFor="pf-year">ปีงบประมาณ</label>
                  <input
                    id="pf-year"
                    className="form-input"
                    value={projectForm.fiscal_year}
                    onChange={e => setProjectForm(f => ({ ...f, fiscal_year: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="form-label" htmlFor="pf-status">สถานะโครงการ</label>
                  <select
                    id="pf-status"
                    className="form-input"
                    value={projectForm.status}
                    onChange={e => setProjectForm(f => ({ ...f, status: e.target.value as ProjectStatus }))}
                  >
                    {PROJECT_STATUSES.map(st => <option key={st} value={st}>{st}</option>)}
                  </select>
                </div>
                <div>
                  <label className="form-label" htmlFor="pf-date">กำหนดวันดำเนินโครงการ</label>
                  <input
                    id="pf-date"
                    className="form-input"
                    type="date"
                    value={projectForm.planned_date}
                    onChange={e => setProjectForm(f => ({ ...f, planned_date: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="form-label" htmlFor="pf-handler">ผู้รับผิดชอบโครงการ</label>
                  {data.canManageAll ? (
                    <select
                      id="pf-handler"
                      className="form-input"
                      value={projectForm.handler_user_id}
                      onChange={e => {
                        const uid = e.target.value
                        const found = data.staff.find(s => s.id === uid)
                        setProjectForm(f => ({
                          ...f,
                          handler_user_id: uid,
                          handler_name: found ? found.full_name : f.handler_name,
                        }))
                      }}
                    >
                      <option value="">-- ระบุชื่อเองด้านล่าง --</option>
                      {data.staff.map(s => (
                        <option key={s.id} value={s.id}>{s.full_name}</option>
                      ))}
                    </select>
                  ) : (
                    <input id="pf-handler" className="form-input" value={projectForm.handler_name} disabled />
                  )}
                </div>
                {data.canManageAll && (
                  <div className="proj-form-full">
                    <label className="form-label" htmlFor="pf-handler-name">ชื่อผู้รับผิดชอบ (แสดงบนเอกสาร A4)</label>
                    <input
                      id="pf-handler-name"
                      className="form-input"
                      value={projectForm.handler_name}
                      onChange={e => setProjectForm(f => ({ ...f, handler_name: e.target.value }))}
                    />
                  </div>
                )}
              </div>

              {!editingProjectId && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <strong style={{ fontSize: 14 }}>รายการวัสดุเบื้องต้น (ไม่บังคับ — เพิ่มภายหลังได้)</strong>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setProjectInitialItems(prev => [...prev, emptyDraftRow()])}
                    >
                      + เพิ่มแถววัสดุ
                    </button>
                  </div>
                  {projectInitialItems.length > 0 && (
                    <div style={{ overflowX: 'auto' }}>
                      <table className="thai-table">
                        <thead>
                          <tr>
                            <th>ชื่อรายการ</th>
                            <th style={{ width: 90 }}>จำนวน</th>
                            <th style={{ width: 90 }}>หน่วย</th>
                            <th style={{ width: 110 }}>ราคา/หน่วย</th>
                            <th style={{ width: 120 }}>รวมเงิน</th>
                            <th style={{ width: 44 }}></th>
                          </tr>
                        </thead>
                        <tbody>
                          {projectInitialItems.map(row => (
                            <tr key={row.key}>
                              <td>
                                <input
                                  className="form-input"
                                  value={row.name}
                                  onChange={e => updateDraftRow(projectInitialItems, setProjectInitialItems, row.key, 'name', e.target.value)}
                                />
                              </td>
                              <td>
                                <input
                                  className="form-input"
                                  type="number"
                                  step="any"
                                  min="0"
                                  value={row.qty}
                                  onChange={e => updateDraftRow(projectInitialItems, setProjectInitialItems, row.key, 'qty', e.target.value)}
                                />
                              </td>
                              <td>
                                <input
                                  className="form-input"
                                  value={row.unit}
                                  onChange={e => updateDraftRow(projectInitialItems, setProjectInitialItems, row.key, 'unit', e.target.value)}
                                />
                              </td>
                              <td>
                                <input
                                  className="form-input"
                                  type="number"
                                  step="any"
                                  min="0"
                                  value={row.unit_price}
                                  onChange={e => updateDraftRow(projectInitialItems, setProjectInitialItems, row.key, 'unit_price', e.target.value)}
                                />
                              </td>
                              <td>
                                <input
                                  className="form-input"
                                  type="number"
                                  step="any"
                                  min="0"
                                  value={row.total_amount}
                                  onChange={e => updateDraftRow(projectInitialItems, setProjectInitialItems, row.key, 'total_amount', e.target.value)}
                                />
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  onClick={() => setProjectInitialItems(prev => prev.filter(r => r.key !== row.key))}
                                >
                                  ×
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="proj-modal-foot">
              <button type="button" className="btn btn-secondary" onClick={() => setProjectModalOpen(false)}>
                ยกเลิก
              </button>
              <LoadingButton type="submit" loading={busy} className="btn btn-primary">
                {editingProjectId ? 'บันทึกการแก้ไข' : 'สร้างโครงการ'}
              </LoadingButton>
            </div>
          </form>
        </div>
      )}

      {/* ── REQUEST / EDIT APPROVAL MODAL ── */}
      {approvalModalOpen && approvalProject && (
        <div className="proj-modal-backdrop" role="dialog" aria-modal="true" aria-label="ขออนุมัติเบิกจ่ายโครงการ">
          <form className="proj-modal proj-modal--wide" onSubmit={handleSubmitApproval}>
            <div className="proj-modal-head">
              <div>
                <h2>
                  {editingApproval
                    ? `แก้ไขคำขออนุมัติ ครั้งที่ ${editingApproval.wave}`
                    : 'ขออนุมัติเบิกจ่ายและออกบันทึกข้อความ (A4)'}
                </h2>
                <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748b' }}>
                  โครงการ{approvalProject.name} · กลุ่ม{approvalProject.department_group}
                </p>
              </div>
              <button type="button" className="btn btn-secondary" onClick={() => setApprovalModalOpen(false)}>
                ปิด
              </button>
            </div>

            <div className="proj-modal-body">
              <div className="proj-form-grid">
                <div>
                  <label className="form-label" htmlFor="ap-date">วันที่ขออนุมัติ *</label>
                  <input
                    id="ap-date"
                    className="form-input"
                    type="date"
                    required
                    value={approvalForm.approval_date}
                    onChange={e => setApprovalForm(f => ({ ...f, approval_date: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="form-label" htmlFor="ap-handler">ผู้ขออนุมัติ / ผู้รับผิดชอบ</label>
                  <input
                    id="ap-handler"
                    className="form-input"
                    value={approvalForm.handler_name}
                    onChange={e => setApprovalForm(f => ({ ...f, handler_name: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="form-label" htmlFor="ap-est1">ผู้ประมาณราคาคนที่ 1</label>
                  <input
                    id="ap-est1"
                    className="form-input"
                    value={approvalForm.estimator_1}
                    onChange={e => setApprovalForm(f => ({ ...f, estimator_1: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="form-label" htmlFor="ap-est2">ผู้ประมาณราคาคนที่ 2</label>
                  <input
                    id="ap-est2"
                    className="form-input"
                    value={approvalForm.estimator_2}
                    onChange={e => setApprovalForm(f => ({ ...f, estimator_2: e.target.value }))}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 14 }}>เลือกรายการวัสดุ / ค่าใช้จ่ายที่ต้องการเบิกในครั้งนี้</strong>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setApprovalRows(rows => rows.map(r => ({ ...r, selected: true })))}
                >
                  เลือกทั้งหมดที่เหลือ
                </button>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table className="thai-table">
                  <thead>
                    <tr>
                      <th style={{ width: 46, textAlign: 'center' }}>เลือก</th>
                      <th>รายการ</th>
                      <th className="proj-num">คงเหลือ</th>
                      <th style={{ width: 150 }}>จำนวน / วงเงินที่เบิก</th>
                      <th className="proj-num">เป็นเงิน (บาท)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {approvalRows.map((row, idx) => {
                      const unitPrice = row.item.unit_price !== null
                        ? row.item.unit_price
                        : row.item.qty && row.item.qty > 0
                          ? roundCurrency(row.item.total_amount / row.item.qty)
                          : 0
                      const lineTotal = !row.selected
                        ? 0
                        : row.item.is_lump_sum
                          ? roundCurrency(Number(row.amount || 0))
                          : roundCurrency(Number(row.qty || 0) * unitPrice)

                      return (
                        <tr key={row.item.id}>
                          <td style={{ textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={e =>
                                setApprovalRows(prev =>
                                  prev.map((r, i) => (i === idx ? { ...r, selected: e.target.checked } : r)),
                                )
                              }
                            />
                          </td>
                          <td>
                            <strong>{row.item.name}</strong>
                            <div style={{ fontSize: 12, color: '#64748b' }}>
                              {row.item.is_lump_sum ? 'แบบเหมาจ่าย' : `ราคา/หน่วย ${formatBaht(unitPrice)} บาท`}
                            </div>
                          </td>
                          <td className="proj-num">
                            {row.item.is_lump_sum
                              ? `${formatBaht(row.item.remaining_amount)} บ.`
                              : `${formatQty(row.item.remaining_qty)} ${row.item.unit}`}
                          </td>
                          <td>
                            {row.item.is_lump_sum ? (
                              <input
                                className="form-input"
                                type="number"
                                step="0.01"
                                min="0"
                                max={row.item.remaining_amount}
                                value={row.amount}
                                onChange={e =>
                                  setApprovalRows(prev =>
                                    prev.map((r, i) => (i === idx ? { ...r, selected: true, amount: e.target.value } : r)),
                                  )
                                }
                              />
                            ) : (
                              <input
                                className="form-input"
                                type="number"
                                step="any"
                                min="0"
                                max={row.item.remaining_qty ?? undefined}
                                value={row.qty}
                                onChange={e =>
                                  setApprovalRows(prev =>
                                    prev.map((r, i) => (i === idx ? { ...r, selected: true, qty: e.target.value } : r)),
                                  )
                                }
                              />
                            )}
                          </td>
                          <td className="proj-num"><strong>{formatBaht(lineTotal)}</strong></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <div
                style={{
                  padding: '12px 16px',
                  borderRadius: 12,
                  background: 'var(--ws-soft, #fff4df)',
                  border: '1px solid var(--ws-line, #ead3ad)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div>
                  <strong>ยอดขออนุมัติรวม: {formatBaht(approvalDraftTotal)} บาท</strong>
                  <div style={{ fontSize: 13, color: 'var(--ws-ink, #80531c)' }}>
                    ({numberToThaiText(approvalDraftTotal)})
                  </div>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 14 }}>
                  <input
                    type="checkbox"
                    checked={approvalForm.with_plan}
                    onChange={e => setApprovalForm(f => ({ ...f, with_plan: e.target.checked }))}
                  />
                  <span>แนบรายละเอียดแผนการดำเนินงานในบันทึกข้อความ</span>
                </label>
              </div>

              {approvalForm.with_plan && (
                <div>
                  <label className="form-label" htmlFor="ap-plan">รายละเอียดแผนการดำเนินงาน / กำหนดการ</label>
                  <textarea
                    id="ap-plan"
                    className="form-input"
                    rows={3}
                    placeholder="ระบุช่วงเวลา กิจกรรม หรือวัตถุประสงค์เพิ่มเติม..."
                    value={approvalForm.plan_detail}
                    onChange={e => setApprovalForm(f => ({ ...f, plan_detail: e.target.value }))}
                  />
                </div>
              )}
            </div>

            <div className="proj-modal-foot">
              <button type="button" className="btn btn-secondary" onClick={() => setApprovalModalOpen(false)}>
                ยกเลิก
              </button>
              <LoadingButton type="submit" loading={busy} className="btn btn-primary">
                {editingApproval ? 'บันทึกการแก้ไขและเปิดเอกสาร A4' : 'ยืนยันขออนุมัติและสร้างเอกสาร A4'}
              </LoadingButton>
            </div>
          </form>
        </div>
      )}

      {/* ── A4 PRINT PREVIEW MODAL ── */}
      <ProjectPrintModal
        open={Boolean(printTarget)}
        title={
          printTarget?.kind === 'approval'
            ? `บันทึกข้อความขออนุมัติและใบประมาณราคา (ครั้งที่ ${printTarget.approval.wave})`
            : printTarget?.kind === 'report'
              ? `รายงานสรุปโครงการ: ${printTarget.project.name}`
              : ''
        }
        subtitle={printTarget ? `โครงการ${printTarget.project.name} · ${data.school.name}` : undefined}
        buildHtml={buildPrintHtml}
        onClose={() => setPrintTarget(null)}
      />

      {/* ── SHARED ALERT / CONFIRM MODAL ── */}
      <AppAlertModal
        open={alert.open}
        type={alert.type}
        title={alert.title}
        message={alert.message}
        confirmTone={alert.confirmTone}
        confirmLabel={alert.confirmLabel}
        onClose={() => setAlert(a => ({ ...a, open: false }))}
        onConfirm={alert.onConfirm}
      />
    </div>
  )
}
