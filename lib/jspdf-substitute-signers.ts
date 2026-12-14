import type { jsPDF } from 'jspdf'
import { ACADEMIC_BANDS, type BandSigner } from './academic-bands'
import { loadImageDataUrl } from './jspdf-thai-font'

type SignerInput = { bandSigners?: BandSigner[]; academicHead: string; director: string }

export async function substituteSignatures(doc: jsPDF, input: SignerInput, bands: ReadonlySet<string | undefined>, date?: string) {
  const leads = ACADEMIC_BANDS.flatMap(({ id, label }) => {
    const person = input.bandSigners?.find(signer => signer.band === id)
    return person && bands.has(id) ? [{ ...person, role: label }] : []
  })
  const signers = [
    ...leads,
    { name: input.academicHead, role: 'หัวหน้าวิชาการ', signatureUrl: null },
    { name: input.director, role: 'ผู้อำนวยการสถานศึกษา', signatureUrl: null },
  ]
  const images = await Promise.all(signers.map(signer => loadImageDataUrl(signer.signatureUrl, 480, .92)))
  const margin = 14
  const width = doc.internal.pageSize.getWidth() - 2 * margin
  const groups = signers.length <= 3 ? [signers] : [signers.slice(0, -Math.ceil(signers.length / 2)), signers.slice(-Math.ceil(signers.length / 2))]
  const lineHeight = 5.8
  let height = 0
  const rows = groups.map(group => {
    const colWidth = width / group.length
    const maxWidth = colWidth - 5
    doc.setFont('THSarabunNew', 'normal')
    doc.setFontSize(14)
    const cells = group.map((signer, index) => ({
      center: margin + colWidth * (index + .5),
      image: images[signers.indexOf(signer)],
      names: doc.splitTextToSize(`(${signer.name || '........................................'})`, maxWidth) as string[],
      role: signer.role,
    }))
    const nameLines = Math.max(...cells.map(cell => cell.names.length))
    const baseline = height + (cells.some(cell => cell.image) ? 14 : 10)
    const roleY = baseline + (nameLines + 1) * lineHeight
    height = roleY + (date ? lineHeight : 0) + 2
    let line = 'ลงชื่อ '
    while (line.length < 48 && doc.getTextWidth(line + '.') < maxWidth) line += '.'
    return { cells, line, baseline, roleY }
  })
  function draw(top: number) {
    doc.setFont('THSarabunNew', 'normal')
    doc.setFontSize(14)
    doc.setTextColor(0)
    for (const { cells, line, baseline, roleY } of rows) {
      for (const { center, image, names, role } of cells) {
        const y = top + baseline
        const options = { align: 'center' as const, lineHeightFactor: 1.15 }
        doc.text(line, center, y, options)
        if (image) {
          const dimensions = doc.getImageProperties(image)
          const scale = Math.min(34 / dimensions.width, 10 / dimensions.height)
          const w = dimensions.width * scale, h = dimensions.height * scale
          doc.addImage(image, dimensions.fileType, center + 4 - w / 2, y - h - .8, w, h)
        }
        doc.text(names, center, y + lineHeight, options)
        doc.text(role, center, top + roleY, options)
        if (date) doc.text(`วันที่ ${date}`, center, top + roleY + lineHeight, options)
      }
    }
  }
  return { height, draw }
}
