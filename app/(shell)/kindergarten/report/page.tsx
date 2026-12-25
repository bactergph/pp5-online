import { verifySession } from '@/lib/dal'
import KindergartenReportView from '@/components/kindergarten/KindergartenReportView'

export const dynamic = 'force-dynamic'

export default async function KindergartenReportPage() {
  await verifySession()
  return <KindergartenReportView />
}
