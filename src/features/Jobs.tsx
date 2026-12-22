import {useState} from 'react'
import type {LocalProject} from '../projects'
import {time,type EventRow} from '../workspace'
import type {Panels} from '../useWorkspace'
import {Table} from './Table'
const operations:Record<string,string>={import:"Import",start:"Runner started",run:"Run suite",failed:"Runner failed",export:"Export report",rejected:"Rejected action",snapshot:"Freeze snapshot",backup:"Create backup",restore:"Restore backup",manual:"Record result"}
type Job=EventRow & {project:LocalProject}
export function collectJobs(tabs:LocalProject[],panels:Panels){
 return tabs.flatMap(project=>{
 const panel=panels[project.id]
 const jobs:Job[]=(panel?.workspace?.history??[]).filter(row=>Object.hasOwn(operations,row.op)).map(row=>({...row,project}))
 if(panel?.auth&&panel.busy&&Object.hasOwn(operations,panel.busy))jobs.unshift({project,id:0,op:panel.busy,detail:"In progress",at:new Date().toISOString(),role:panel.auth.role})
 return jobs
 }).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))
}
export function Jobs({jobs,tabs}:{jobs:Job[],tabs:LocalProject[]}){
 const [filter,scope]=useState('')
 const [query,search]=useState('')
 const visible=jobs.filter(j=>(!filter||j.project.id===filter)&&[operations[j.op],j.detail,"J"+j.id,j.project.name].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
 return <>
 <footer>
 <select aria-label="Project" value={filter} onChange={e=>scope(e.target.value)}><option value="">All open projects</option>{tabs.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
 <input type="search" aria-label="Search activity" placeholder="Search activity" value={query} onChange={e=>search(e.target.value)}/>
 </footer>
 <Table title="Recent activity" columns={["Project","Action","Time","Details"]} rows={visible.map(j=>[j.project.name,(j.id?'J'+j.id+' · ':'')+operations[j.op],time(j.at),j.detail||'Completed'])}/>
 </>
}
