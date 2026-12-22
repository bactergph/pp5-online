'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  DEFAULT_PROJECT_PRINT_LAYOUT,
  type ProjectPrintLayout,
} from '@/lib/project-documents'

const STORAGE_KEY = 'jarnsek.projects.printLayout.v1'

type Props = {
  open: boolean
  title: string
  subtitle?: string
  buildHtml: (layout: ProjectPrintLayout) => string
  onClose: () => void
}

function loadSavedLayout(): ProjectPrintLayout {
  if (typeof window === 'undefined') return DEFAULT_PROJECT_PRINT_LAYOUT
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_PROJECT_PRINT_LAYOUT
    const parsed = JSON.parse(raw) as Partial<ProjectPrintLayout>
    return {
      marginMm: Number(parsed.marginMm ?? DEFAULT_PROJECT_PRINT_LAYOUT.marginMm),
      fontSizePt: Number(parsed.fontSizePt ?? DEFAULT_PROJECT_PRINT_LAYOUT.fontSizePt),
      lineHeight: Number(parsed.lineHeight ?? DEFAULT_PROJECT_PRINT_LAYOUT.lineHeight),
      signatureGapPx: Number(parsed.signatureGapPx ?? DEFAULT_PROJECT_PRINT_LAYOUT.signatureGapPx),
      compactTable: Boolean(parsed.compactTable ?? DEFAULT_PROJECT_PRINT_LAYOUT.compactTable),
    }
  } catch {
    return DEFAULT_PROJECT_PRINT_LAYOUT
  }
}

export default function ProjectPrintModal({ open, title, subtitle, buildHtml, onClose }: Props) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const [layout, setLayout] = useState<ProjectPrintLayout>(() => loadSavedLayout())

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  const html = useMemo(() => (open ? buildHtml(layout) : ''), [open, buildHtml, layout])

  function updateLayout(patch: Partial<ProjectPrintLayout>) {
    setLayout(prev => {
      const next = { ...prev, ...patch }
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Ignore storage errors in private mode
      }
      return next
    })
  }

  function resetLayout() {
    updateLayout(DEFAULT_PROJECT_PRINT_LAYOUT)
  }

  function handlePrint() {
    const win = iframeRef.current?.contentWindow
    if (!win) return
    win.focus()
    win.print()
  }

  if (!open) return null

  return (
    <div className="proj-modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="proj-modal proj-modal--wide">
        <div className="proj-modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p style={{ margin: '2px 0 0', fontSize: 13, color: '#64748b' }}>{subtitle}</p>}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-primary" onClick={handlePrint}>
              พิมพ์ / บันทึก PDF (A4)
            </button>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              ปิด
            </button>
          </div>
        </div>

        <div className="proj-modal-body">
          <div className="proj-print-layout">
            <aside className="proj-print-controls">
              <strong style={{ fontSize: 14, color: '#0f172a' }}>ปรับระยะหน้ากระดาษ A4</strong>
              <p style={{ margin: 0, fontSize: 12, color: '#64748b' }}>
                ค่าที่ปรับจะบันทึกไว้ในเครื่องนี้ให้อัตโนมัติ และไม่มีสีธีมหน้าจอปนในกระดาษพิมพ์
              </p>

              <label className="form-label" style={{ margin: 0 }}>
                ขอบกระดาษ: {layout.marginMm} มม.
                <input
                  type="range"
                  min={10}
                  max={25}
                  step={1}
                  value={layout.marginMm}
                  onChange={e => updateLayout({ marginMm: Number(e.target.value) })}
                  style={{ width: '100%' }}
                />
              </label>

              <label className="form-label" style={{ margin: 0 }}>
                ขนาดตัวอักษร: {layout.fontSizePt} pt
                <input
                  type="range"
                  min={12}
                  max={17}
                  step={0.5}
                  value={layout.fontSizePt}
                  onChange={e => updateLayout({ fontSizePt: Number(e.target.value) })}
                  style={{ width: '100%' }}
                />
              </label>

              <label className="form-label" style={{ margin: 0 }}>
                ระยะบรรทัด: {layout.lineHeight.toFixed(2)}
                <input
                  type="range"
                  min={1.2}
                  max={1.75}
                  step={0.05}
                  value={layout.lineHeight}
                  onChange={e => updateLayout({ lineHeight: Number(e.target.value) })}
                  style={{ width: '100%' }}
                />
              </label>

              <label className="form-label" style={{ margin: 0 }}>
                ช่องว่างลายเซ็น: {layout.signatureGapPx} px
                <input
                  type="range"
                  min={18}
                  max={48}
                  step={2}
                  value={layout.signatureGapPx}
                  onChange={e => updateLayout({ signatureGapPx: Number(e.target.value) })}
                  style={{ width: '100%' }}
                />
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer', minHeight: 44 }}>
                <input
                  type="checkbox"
                  checked={layout.compactTable}
                  onChange={e => updateLayout({ compactTable: e.target.checked })}
                />
                <span>ตารางรายการแบบกระชับ</span>
              </label>

              <button type="button" className="btn btn-secondary" onClick={resetLayout} style={{ marginTop: 'auto' }}>
                รีเซ็ตค่ามาตรฐาน
              </button>
            </aside>

            <iframe
              ref={iframeRef}
              title={title}
              srcDoc={html}
              className="proj-print-iframe"
            />
          </div>
        </div>
      </div>
    </div>
  )
}
