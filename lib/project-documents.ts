// XSS-safe A4 Thai official document builders for School Projects module.
// Strictly isolated from screen workspace themes (per docs/UI-DESIGN-SYSTEM.md).

import {
  departmentHeadForGroup,
  escapeHtml,
  formatBaht,
  formatQty,
  formatThaiDate,
  numberToThaiText,
  type ProjectApprovalItemSnapshot,
  type ProjectSettings,
  type SchoolProject,
  type SchoolProjectApproval,
  type SchoolProjectSchoolInfo,
  type SchoolProjectTransaction,
} from './projects'

export type ProjectPrintLayout = {
  marginMm: number
  fontSizePt: number
  lineHeight: number
  signatureGapPx: number
  compactTable: boolean
}

export const DEFAULT_PROJECT_PRINT_LAYOUT: ProjectPrintLayout = {
  marginMm: 16,
  fontSizePt: 15,
  lineHeight: 1.45,
  signatureGapPx: 30,
  compactTable: false,
}

const ITEMS_PER_PAGE = 20

function clampLayout(layout?: Partial<ProjectPrintLayout>): ProjectPrintLayout {
  const m = Number(layout?.marginMm ?? DEFAULT_PROJECT_PRINT_LAYOUT.marginMm)
  const f = Number(layout?.fontSizePt ?? DEFAULT_PROJECT_PRINT_LAYOUT.fontSizePt)
  const lh = Number(layout?.lineHeight ?? DEFAULT_PROJECT_PRINT_LAYOUT.lineHeight)
  const sg = Number(layout?.signatureGapPx ?? DEFAULT_PROJECT_PRINT_LAYOUT.signatureGapPx)
  return {
    marginMm: Number.isFinite(m) ? Math.min(28, Math.max(8, m)) : DEFAULT_PROJECT_PRINT_LAYOUT.marginMm,
    fontSizePt: Number.isFinite(f) ? Math.min(18, Math.max(11, f)) : DEFAULT_PROJECT_PRINT_LAYOUT.fontSizePt,
    lineHeight: Number.isFinite(lh) ? Math.min(1.9, Math.max(1.15, lh)) : DEFAULT_PROJECT_PRINT_LAYOUT.lineHeight,
    signatureGapPx: Number.isFinite(sg) ? Math.min(56, Math.max(16, sg)) : DEFAULT_PROJECT_PRINT_LAYOUT.signatureGapPx,
    compactTable: Boolean(layout?.compactTable),
  }
}

function baseDocumentStyles(layout: ProjectPrintLayout): string {
  const cellPad = layout.compactTable ? '3px 6px' : '5px 8px'
  return `
    @page { size: A4 portrait; margin: ${layout.marginMm}mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #e9eef5;
      color: #111827;
      font-family: 'Sarabun', 'TH Sarabun New', 'Noto Sans Thai', sans-serif;
      font-size: ${layout.fontSizePt}pt;
      line-height: ${layout.lineHeight};
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet {
      width: 210mm;
      min-height: 297mm;
      margin: 12px auto;
      padding: ${layout.marginMm}mm;
      background: #ffffff;
      box-shadow: 0 4px 18px rgba(15, 23, 42, 0.14);
      position: relative;
      page-break-after: always;
    }
    .sheet:last-child { page-break-after: auto; }
    @media print {
      html, body { background: #ffffff; }
      .sheet {
        width: auto;
        min-height: auto;
        margin: 0;
        padding: 0;
        box-shadow: none;
      }
    }
    .memo-header {
      display: grid;
      grid-template-columns: 64px 1fr 64px;
      align-items: center;
      margin-bottom: 10px;
    }
    .memo-emblem {
      width: 54px;
      height: 54px;
      display: grid;
      place-items: center;
      border: 1.5px solid #111827;
      border-radius: 50%;
      font-size: 11pt;
      font-weight: 700;
    }
    .memo-emblem img {
      width: 48px;
      height: 48px;
      object-fit: contain;
    }
    .memo-title {
      text-align: center;
      font-size: 1.35em;
      font-weight: 700;
      letter-spacing: 0.02em;
    }
    .memo-meta {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 10px;
    }
    .memo-meta td {
      padding: 2px 4px;
      vertical-align: top;
    }
    .memo-meta .label {
      font-weight: 700;
      white-space: nowrap;
      width: 82px;
    }
    .memo-rule {
      border: 0;
      border-top: 1.5px solid #111827;
      margin: 8px 0 12px;
    }
    .indent { text-indent: 2.2cm; text-align: justify; margin: 0 0 10px; }
    .paragraph { margin: 0 0 10px; text-align: justify; }
    .plan-box {
      border: 1px solid #374151;
      border-radius: 4px;
      padding: 8px 12px;
      margin: 8px 0 12px;
      background: #f9fafb;
      white-space: pre-wrap;
    }
    .sig-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px 24px;
      margin-top: 18px;
    }
    .sig-box {
      text-align: center;
      break-inside: avoid;
    }
    .sig-box--full {
      grid-column: 1 / -1;
      max-width: 68%;
      margin: 8px auto 0;
    }
    .sig-line {
      margin-top: ${layout.signatureGapPx}px;
      margin-bottom: 2px;
    }
    .sig-role {
      font-size: 0.92em;
    }
    .doc-heading {
      text-align: center;
      margin-bottom: 12px;
    }
    .doc-heading h1 {
      margin: 0;
      font-size: 1.25em;
      font-weight: 700;
    }
    .doc-heading p {
      margin: 2px 0 0;
      font-size: 0.95em;
    }
    table.doc-table {
      width: 100%;
      border-collapse: collapse;
      margin: 8px 0 12px;
      font-size: 0.92em;
    }
    table.doc-table th,
    table.doc-table td {
      border: 1px solid #111827;
      padding: ${cellPad};
      vertical-align: top;
    }
    table.doc-table th {
      background: #f3f4f6;
      font-weight: 700;
      text-align: center;
    }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .center { text-align: center; }
    .summary-strip {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin: 10px 0 14px;
    }
    .summary-cell {
      border: 1px solid #111827;
      padding: 6px 8px;
      text-align: center;
    }
    .summary-cell .k { font-size: 0.85em; color: #374151; }
    .summary-cell .v { font-size: 1.05em; font-weight: 700; margin-top: 2px; }
    .page-foot {
      margin-top: 8px;
      text-align: right;
      font-size: 0.85em;
      color: #4b5563;
    }
  `
}

function wrapHtmlDocument(title: string, bodyHtml: string, layout: ProjectPrintLayout): string {
  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>${baseDocumentStyles(layout)}</style>
</head>
<body>${bodyHtml}</body>
</html>`
}

function signatureBlock(
  label: string,
  name: string,
  roleTitle: string,
  extraClass = '',
  approvalCheckboxes = false,
): string {
  const safeName = name.trim() ? `(${escapeHtml(name.trim())})` : '(....................................................)'
  const checks = approvalCheckboxes
    ? `<div style="margin-bottom:6px;font-weight:700;">[ &nbsp; ] อนุมัติ &nbsp;&nbsp;&nbsp;&nbsp; [ &nbsp; ] ไม่อนุมัติ</div>`
    : ''
  return `
    <div class="sig-box ${extraClass}">
      ${checks}
      <div>${escapeHtml(label)}</div>
      <div class="sig-line">ลงชื่อ ....................................................</div>
      <div>${safeName}</div>
      <div class="sig-role">${escapeHtml(roleTitle)}</div>
    </div>
  `
}

export function buildApprovalDocumentHtml(params: {
  school: SchoolProjectSchoolInfo
  settings: ProjectSettings
  project: SchoolProject
  approval: SchoolProjectApproval
  layout?: Partial<ProjectPrintLayout>
}): string {
  const { school, settings, project, approval } = params
  const layout = clampLayout(params.layout)
  const items: ProjectApprovalItemSnapshot[] = Array.isArray(approval.items_snapshot)
    ? approval.items_snapshot
    : []

  const schoolName = school.name || 'โรงเรียน'
  const deptHead = departmentHeadForGroup(settings, project.department_group)
  const handlerName = approval.handler_name || project.handler_name || ''
  const estimator1 = approval.estimator_1 || settings.price_estimator_1 || ''
  const estimator2 = approval.estimator_2 || settings.price_estimator_2 || ''
  const dateText = formatThaiDate(approval.approval_date)
  const totalBaht = formatBaht(approval.total_amount)
  const totalThaiWords = numberToThaiText(approval.total_amount)

  const emblemHtml = school.logo_url
    ? `<img src="${escapeHtml(school.logo_url)}" alt="ตราสัญลักษณ์โรงเรียน" />`
    : `<span>ครุฑ</span>`

  const planSection = approval.with_plan && approval.plan_detail.trim()
    ? `<div class="paragraph"><strong>แผนการดำเนินงาน / รายละเอียดเพิ่มเติม:</strong></div>
       <div class="plan-box">${escapeHtml(approval.plan_detail.trim())}</div>`
    : ''

  // Page 1: Official Memo (บันทึกข้อความ)
  const memoSheet = `
    <section class="sheet">
      <div class="memo-header">
        <div class="memo-emblem">${emblemHtml}</div>
        <div class="memo-title">บันทึกข้อความ</div>
        <div></div>
      </div>
      <table class="memo-meta">
        <tr>
          <td class="label">ส่วนราชการ</td>
          <td>${escapeHtml(schoolName)} &nbsp; กลุ่มงาน${escapeHtml(project.department_group)}</td>
        </tr>
        <tr>
          <td class="label">ที่</td>
          <td>.................................................... &nbsp;&nbsp; <strong>วันที่</strong> ${escapeHtml(dateText)}</td>
        </tr>
        <tr>
          <td class="label">เรื่อง</td>
          <td><strong>ขออนุมัติดำเนินโครงการและเบิกจ่ายงบประมาณ โครงการ${escapeHtml(project.name)} (ครั้งที่ ${approval.wave})</strong></td>
        </tr>
      </table>
      <hr class="memo-rule" />
      <div class="paragraph"><strong>เรียน</strong> ผู้อำนวยการ${escapeHtml(schoolName)}</div>
      <p class="indent">
        ด้วยกลุ่มงาน${escapeHtml(project.department_group)} มีความประสงค์จะดำเนินการตามแผนปฏิบัติการประจำปีงบประมาณ ${escapeHtml(project.fiscal_year || settings.fiscal_year)}
        โครงการ${escapeHtml(project.name)} ซึ่งได้รับอนุมัติงบประมาณทั้งสิ้น ${escapeHtml(formatBaht(project.budget))} บาท
        ในการนี้จึงขออนุมัติเบิกจ่ายงบประมาณและจัดซื้อจัดจ้างวัสดุ/ค่าใช้จ่าย ครั้งที่ ${approval.wave}
        จำนวน ${items.length} รายการ รวมเป็นเงินทั้งสิ้น <strong>${escapeHtml(totalBaht)} บาท</strong>
        (${escapeHtml(totalThaiWords)}) รายละเอียดดังใบประมาณราคาที่แนบมาพร้อมนี้
      </p>
      ${planSection}
      <p class="indent">จึงเรียนมาเพื่อโปรดพิจารณาอนุมัติ</p>

      <div class="sig-grid">
        ${signatureBlock('ผู้ขออนุมัติ / ผู้รับผิดชอบโครงการ', handlerName, 'ผู้รับผิดชอบโครงการ')}
        ${signatureBlock('ความเห็นหัวหน้ากลุ่มงาน', deptHead, `หัวหน้ากลุ่ม${project.department_group}`)}
        ${signatureBlock('ตรวจสอบด้านพัสดุ', settings.purchasing_name, 'เจ้าหน้าที่พัสดุ')}
        ${signatureBlock('ตรวจสอบด้านการเงิน', settings.finance_name, 'เจ้าหน้าที่การเงิน')}
        ${signatureBlock('ตรวจสอบแผนปฏิบัติการ', settings.planning_head, 'หัวหน้างานแผนงานและงบประมาณ')}
        ${signatureBlock('คำสั่งผู้อำนวยการสถานศึกษา', school.director_name || '', `ผู้อำนวยการ${schoolName}`, '', true)}
      </div>
    </section>
  `

  // Page 2+: Paginated Price Estimate (ใบประมาณราคา / รายการวัสดุ)
  const chunks: ProjectApprovalItemSnapshot[][] = []
  for (let i = 0; i < items.length; i += ITEMS_PER_PAGE) {
    chunks.push(items.slice(i, i + ITEMS_PER_PAGE))
  }
  if (chunks.length === 0) chunks.push([])

  const estimateSheets = chunks.map((chunk, pageIndex) => {
    const startIdx = pageIndex * ITEMS_PER_PAGE
    const isLast = pageIndex === chunks.length - 1
    const rowsHtml = chunk.length
      ? chunk
          .map((item, idx) => {
            const qtyText = item.qty !== null && item.qty > 0 ? formatQty(item.qty) : '-'
            const unitPriceText = item.unit_price !== null && item.unit_price > 0 ? formatBaht(item.unit_price) : '-'
            return `
              <tr>
                <td class="center">${startIdx + idx + 1}</td>
                <td>${escapeHtml(item.name)}</td>
                <td class="num">${escapeHtml(qtyText)}</td>
                <td class="center">${escapeHtml(item.unit || (item.qty ? '' : 'เหมาจ่าย'))}</td>
                <td class="num">${escapeHtml(unitPriceText)}</td>
                <td class="num">${escapeHtml(formatBaht(item.total_amount))}</td>
              </tr>
            `
          })
          .join('')
      : `<tr><td colspan="6" class="center">ไม่มีรายการวัสดุ</td></tr>`

    const totalRowHtml = isLast
      ? `
        <tr>
          <td colspan="5" style="text-align:right;font-weight:700;">รวมเป็นเงินทั้งสิ้น (${escapeHtml(totalThaiWords)})</td>
          <td class="num" style="font-weight:700;">${escapeHtml(totalBaht)}</td>
        </tr>
      `
      : ''

    const estimatorsHtml = isLast
      ? `
        <div class="sig-grid" style="margin-top:20px;">
          ${signatureBlock('ผู้ประมาณราคาคนที่ 1', estimator1, 'กรรมการกำหนดราคากลาง / ผู้ประมาณราคา')}
          ${signatureBlock('ผู้ประมาณราคาคนที่ 2', estimator2, 'กรรมการกำหนดราคากลาง / ผู้ประมาณราคา')}
          ${signatureBlock('ผู้ตรวจสอบ / ผู้รับผิดชอบโครงการ', handlerName, 'ผู้รับผิดชอบโครงการ', 'sig-box--full')}
        </div>
      `
      : ''

    return `
      <section class="sheet">
        <div class="doc-heading">
          <h1>ใบประมาณราคาและรายละเอียดวัสดุ / ค่าใช้จ่าย</h1>
          <p>โครงการ${escapeHtml(project.name)} (ขออนุมัติครั้งที่ ${approval.wave}) · ${escapeHtml(schoolName)}</p>
          <p>กลุ่มงาน${escapeHtml(project.department_group)} · ปีงบประมาณ ${escapeHtml(project.fiscal_year || settings.fiscal_year)} · วันที่ ${escapeHtml(dateText)}</p>
        </div>
        <table class="doc-table">
          <thead>
            <tr>
              <th style="width:46px;">ลำดับ</th>
              <th>รายการวัสดุ / ค่าใช้จ่าย</th>
              <th style="width:74px;">จำนวน</th>
              <th style="width:78px;">หน่วย</th>
              <th style="width:96px;">ราคา/หน่วย</th>
              <th style="width:108px;">จำนวนเงิน (บาท)</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
            ${totalRowHtml}
          </tbody>
        </table>
        ${estimatorsHtml}
        <div class="page-foot">หน้า ${pageIndex + 1} / ${chunks.length}</div>
      </section>
    `
  })

  return wrapHtmlDocument(
    `บันทึกขออนุมัติ - ${project.name} (ครั้งที่ ${approval.wave})`,
    memoSheet + estimateSheets.join(''),
    layout,
  )
}

export function buildCompletionReportHtml(params: {
  school: SchoolProjectSchoolInfo
  settings: ProjectSettings
  project: SchoolProject
  approvals: SchoolProjectApproval[]
  transactions: SchoolProjectTransaction[]
  layout?: Partial<ProjectPrintLayout>
}): string {
  const { school, settings, project, approvals, transactions } = params
  const layout = clampLayout(params.layout)
  const schoolName = school.name || 'โรงเรียน'
  const deptHead = departmentHeadForGroup(settings, project.department_group)

  const projectApprovals = [...approvals]
    .filter(a => a.project_id === project.id)
    .sort((a, b) => a.wave - b.wave)

  const projectTx = [...transactions]
    .filter(tx => tx.project_id === project.id)
    .sort((a, b) => a.wave - b.wave || a.tx_date.localeCompare(b.tx_date))

  const spent = projectTx.reduce((sum, tx) => sum + Number(tx.total_amount || 0), 0)
  const remaining = project.budget - spent
  const pct = project.budget > 0 ? Math.min(100, Math.round((spent / project.budget) * 1000) / 10) : 0

  const wavesRows = projectApprovals.length
    ? projectApprovals
        .map(
          a => `
            <tr>
              <td class="center">ครั้งที่ ${a.wave}</td>
              <td class="center">${escapeHtml(formatThaiDate(a.approval_date))}</td>
              <td>${escapeHtml(a.handler_name || project.handler_name || '-')}</td>
              <td class="center">${Array.isArray(a.items_snapshot) ? a.items_snapshot.length : 0} รายการ</td>
              <td class="num">${escapeHtml(formatBaht(a.total_amount))}</td>
            </tr>
          `,
        )
        .join('')
    : `<tr><td colspan="5" class="center">ยังไม่มีประวัติการขออนุมัติ</td></tr>`

  const txRows = projectTx.length
    ? projectTx
        .map(
          (tx, idx) => `
            <tr>
              <td class="center">${idx + 1}</td>
              <td class="center">${tx.wave}</td>
              <td class="center">${escapeHtml(formatThaiDate(tx.tx_date))}</td>
              <td>${escapeHtml(tx.item_name)}</td>
              <td class="num">${escapeHtml(tx.qty !== null && tx.qty > 0 ? formatQty(tx.qty) : '-')}</td>
              <td class="center">${escapeHtml(tx.unit || '-')}</td>
              <td class="num">${escapeHtml(formatBaht(tx.total_amount))}</td>
            </tr>
          `,
        )
        .join('')
    : `<tr><td colspan="7" class="center">ยังไม่มีรายการเบิกจ่าย</td></tr>`

  const body = `
    <section class="sheet">
      <div class="doc-heading">
        <h1>รายงานสรุปผลการดำเนินโครงการและเบิกจ่ายงบประมาณ</h1>
        <p>${escapeHtml(schoolName)} · ปีงบประมาณ ${escapeHtml(project.fiscal_year || settings.fiscal_year)}</p>
      </div>

      <table class="memo-meta">
        <tr>
          <td class="label">ชื่อโครงการ</td>
          <td><strong>${escapeHtml(project.name)}</strong></td>
        </tr>
        <tr>
          <td class="label">กลุ่มงาน</td>
          <td>${escapeHtml(project.department_group)} &nbsp;&nbsp; <strong>สถานะ:</strong> ${escapeHtml(project.status)}</td>
        </tr>
        <tr>
          <td class="label">ผู้รับผิดชอบ</td>
          <td>${escapeHtml(project.handler_name || '-')} &nbsp;&nbsp; <strong>กำหนดดำเนินการ:</strong> ${escapeHtml(formatThaiDate(project.planned_date))}</td>
        </tr>
      </table>

      <div class="summary-strip">
        <div class="summary-cell">
          <div class="k">งบประมาณได้รับ</div>
          <div class="v">${escapeHtml(formatBaht(project.budget))}</div>
        </div>
        <div class="summary-cell">
          <div class="k">เบิกจ่ายแล้ว</div>
          <div class="v">${escapeHtml(formatBaht(spent))}</div>
        </div>
        <div class="summary-cell">
          <div class="k">คงเหลือ</div>
          <div class="v">${escapeHtml(formatBaht(remaining))}</div>
        </div>
        <div class="summary-cell">
          <div class="k">ร้อยละการเบิกจ่าย</div>
          <div class="v">${pct}%</div>
        </div>
      </div>

      <div class="paragraph"><strong>1. สรุปการขออนุมัติเบิกจ่ายรายครั้ง</strong></div>
      <table class="doc-table">
        <thead>
          <tr>
            <th style="width:80px;">ครั้งที่</th>
            <th style="width:130px;">วันที่ขออนุมัติ</th>
            <th>ผู้ขออนุมัติ</th>
            <th style="width:90px;">จำนวนรายการ</th>
            <th style="width:110px;">จำนวนเงิน (บาท)</th>
          </tr>
        </thead>
        <tbody>
          ${wavesRows}
          <tr>
            <td colspan="4" style="text-align:right;font-weight:700;">รวมเบิกจ่ายทั้งสิ้น (${escapeHtml(numberToThaiText(spent))})</td>
            <td class="num" style="font-weight:700;">${escapeHtml(formatBaht(spent))}</td>
          </tr>
        </tbody>
      </table>

      <div class="paragraph"><strong>2. รายละเอียดการเบิกจ่ายวัสดุและค่าใช้จ่าย</strong></div>
      <table class="doc-table">
        <thead>
          <tr>
            <th style="width:42px;">ที่</th>
            <th style="width:52px;">ครั้ง</th>
            <th style="width:110px;">วันที่</th>
            <th>รายการ</th>
            <th style="width:64px;">จำนวน</th>
            <th style="width:66px;">หน่วย</th>
            <th style="width:96px;">เป็นเงิน (บาท)</th>
          </tr>
        </thead>
        <tbody>
          ${txRows}
        </tbody>
      </table>

      <div class="sig-grid">
        ${signatureBlock('ผู้รายงาน / ผู้รับผิดชอบโครงการ', project.handler_name || '', 'ผู้รับผิดชอบโครงการ')}
        ${signatureBlock('ผู้ตรวจสอบ', deptHead, `หัวหน้ากลุ่ม${project.department_group}`)}
        ${signatureBlock('รับทราบ / อนุมัติรายงาน', school.director_name || '', `ผู้อำนวยการ${schoolName}`, 'sig-box--full')}
      </div>
    </section>
  `

  return wrapHtmlDocument(`รายงานสรุปโครงการ - ${project.name}`, body, layout)
}
