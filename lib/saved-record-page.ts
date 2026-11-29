export const SAVED_RECORD_PAGE_SIZE=25
export function savedRecordPage<T>(records:T[],requestedPage:number){
  const total=records.length,pages=Math.max(1,Math.ceil(total/SAVED_RECORD_PAGE_SIZE))
  const page=Math.min(pages,Math.max(1,Math.floor(requestedPage)||1)),offset=(page-1)*SAVED_RECORD_PAGE_SIZE
  return {items:records.slice(offset,offset+SAVED_RECORD_PAGE_SIZE),page,pages,total,start:total?offset+1:0,end:Math.min(offset+SAVED_RECORD_PAGE_SIZE,total)}
}
