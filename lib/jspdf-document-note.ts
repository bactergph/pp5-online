import type {jsPDF} from 'jspdf'
import {documentFooterNote} from './document-footer-note'

/** Continue a footer note within the same body limits used by the table. */
export function appendDocumentNote(doc:jsPDF,note:string|undefined|null,options:{y:number;top:number;bottom:number;left:number;width:number;header:()=>void}){
  const value=documentFooterNote(note)
  if(!value)return options.y
  let y=options.y+8
  doc.setFont('THSarabunNew','normal');doc.setFontSize(14)
  const lines=doc.splitTextToSize('หมายเหตุ: '+value,options.width) as string[]
  for(const line of lines){
    if(y+2>options.bottom){doc.addPage();options.header();y=options.top+5;doc.setFont('THSarabunNew','normal');doc.setFontSize(14)}
    doc.setTextColor(0);doc.text(line,options.left,y);y+=5.7
  }
  return y-3.7
}
