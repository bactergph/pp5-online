import { verifySession } from '@/lib/dal'
import { fetchProjectsWorkspace } from './actions'
import ProjectsWorkspace from '@/components/projects/ProjectsWorkspace'

export const dynamic = 'force-dynamic'

export default async function ProjectsPage() {
  await verifySession()
  const initialData = await fetchProjectsWorkspace()
  return <ProjectsWorkspace initialData={initialData} />
}
