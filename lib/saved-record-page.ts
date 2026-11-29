export const SAVED_RECORD_PAGE_SIZE=15
export type SavedRecordPageSize=10|15|'all'
export function savedRecordPage<T>(records:T[],requestedPage:number,pageSize:SavedRecordPageSize=SAVED_RECORD_PAGE_SIZE){
  const total=records.length,size=pageSize==='all'?Math.max(1,total):pageSize===10?10:15,pages=Math.max(1,Math.ceil(total/size))
  const page=Math.min(pages,Math.max(1,Math.floor(requestedPage)||1)),offset=(page-1)*size
  return {items:records.slice(offset,offset+size),page,pages,total,start:total?offset+1:0,end:Math.min(offset+size,total),pageSize}
}
