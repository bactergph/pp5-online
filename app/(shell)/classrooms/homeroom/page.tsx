'use client'
import {useState} from 'react'
import HomeroomAssignments from '@/components/settings/HomeroomAssignments'
import ClassroomCoverageDesk from '@/components/schedules/ClassroomCoverageDesk'
import OnlineScheduleProvider from '@/components/schedules/OnlineScheduleProvider'

export default function HomeroomTeachersPage() {
  const [coverage,setCoverage]=useState(false)
  return coverage?<OnlineScheduleProvider><ClassroomCoverageDesk backLabel="กลับกำหนดครูประจำชั้น" onBack={()=>setCoverage(false)}/></OnlineScheduleProvider>:<HomeroomAssignments onCoverage={()=>setCoverage(true)}/>
}
