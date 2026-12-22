import {useState} from 'react'
import {ArrowRight,Check,FilePenLine,MessageCircleQuestion,Plus} from 'lucide-react'
import type {Props} from './actions'

export function Requirements({w,lead,act,busy,go,error}:Props){
 const {requirements,approved,plan}=w.state
 const [editing,select]=useState<number>()
 const entry=requirements.find(r=>r.id===editing)
 const locked=lead||approved
 const questions=requirements.filter(r=>r.questions).length
 return <>
 <div className="intro">Describe what the feature should do and how you’ll know it works. Resolve open questions before approval.</div>
 <div className="analysis">
 <div className="register">
 <h2>In scope <span>{requirements.length}</span></h2>
 {requirements.map(r=><button key={r.id} aria-current={editing===r.id?'true':undefined} onClick={()=>select(r.id)}>
 <span>R{r.id}</span><b>{r.title}</b>{r.questions?<MessageCircleQuestion aria-label="Open question"/>:<Check aria-label="Reviewed"/>}
 </button>)}
 {!locked&&<button onClick={()=>select(undefined)} aria-current={!entry?'true':undefined}><Plus/>New requirement</button>}
 {!requirements.length&&<p>Start with one feature or user story.</p>}
 </div>
 <section className="editor">
 <h2><FilePenLine/>{entry?'Requirement R'+entry.id:locked?'Review requirements':'New requirement'}</h2>
 {locked&&!entry?<p>Select a requirement to read its acceptance criteria.</p>:
 <form key={(entry?.id??'new')+'-'+requirements.length} onSubmit={e=>{
 e.preventDefault()
 const values=Object.fromEntries(new FormData(e.currentTarget))
 for(const [key,raw] of Object.entries(values)){
 const value=String(raw).trim()
 if(['title','acceptance'].includes(key)&&!value)return error('Enter the feature and its acceptance criteria.')
 if(new TextEncoder().encode(value).length>4096)return error('Keep each field under 4096 bytes.')
 }
 void act('requirement',{...values,id:entry?.id})
 }}>
 <fieldset disabled={locked||!!busy}>
 <label>Feature or user story<input name="title" required defaultValue={entry?.title} placeholder="Sign in with email and password"/></label>
 <label>Acceptance criteria<textarea name="acceptance" required defaultValue={entry?.acceptance} placeholder="A valid account opens the dashboard. An incorrect password keeps the user signed out."/></label>
 <label>Risks <small>Optional</small><input name="risk" defaultValue={entry?.risk} placeholder="Repeated attempts could lock out a valid user."/></label>
 <label>Open questions <small>Optional</small><textarea name="questions" rows={2} defaultValue={entry?.questions} placeholder="How many failed attempts trigger a lockout?"/></label>
 {entry?.questions&&<small>Update the criteria with the answer and clear this field to resolve the question.</small>}
 {!locked&&<button className="primary">{entry?'Save changes':'Add requirement'}</button>}
 </fieldset></form>}
 </section>
 </div>
 <footer>{questions>0&&<span>{questions} requirements need clarification</span>}
 {requirements.length>0&&<button className="end" onClick={()=>go(plan?'Test cases':'Plan & risks')}>{plan?'Review test cases':'Plan testing'}<ArrowRight/></button>}</footer>
 </>
}
