import { verifySession } from '@/lib/dal'
import KindergartenEvaluationEntry from '@/components/kindergarten/KindergartenEvaluationEntry'

export const dynamic = 'force-dynamic'

export default async function KindergartenEvaluationPage() {
  await verifySession()
  return <KindergartenEvaluationEntry />
}
