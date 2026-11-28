export type DocumentNoteChange={expectedNote:string|null;note:string}
export function documentFooterNote(value:unknown):string{
  if(value===undefined||value===null)return ''
  if(typeof value!=='string'||value.length>2000)throw Error('หมายเหตุท้ายเอกสารต้องไม่เกิน 2,000 ตัวอักษร')
  return value.trim()
}
