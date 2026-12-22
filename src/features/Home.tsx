import {ArrowUpRight,Folder,FolderOpen,Search} from 'lucide-react'
import {useState} from 'react'
import type {ProjectManager} from '../projects'

function FolderDrawing(){
 return <svg className="drawing" aria-hidden="true" viewBox="0 0 280 208" fill="none" strokeLinejoin="round">
 <defs><pattern id="dots" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r=".85" fill="currentColor" opacity=".26"/></pattern></defs>
 <path fill="url(#dots)" d="M0 0h280v208H0z"/>
 <g stroke="#7a8799" strokeDasharray="4 5" opacity=".5"><path d="M15 142 168 58l108 57M73 183l153-84M58 36l188 104M46 58l197 108"/></g>
 <path d="M40 133 138 187 243 131 144 77Z" fill="#10151b" stroke="#404955"/>
 <path d="M52 131 146 181 145 85 93 57 83 38 52 22Z" fill="#193854" stroke="#71b5e9"/>
 <path d="M52 22 58 19 89 35 99 54 151 82 145 85 93 57 83 38Z" fill="#5286ac" stroke="#8cc2e8"/>
 <g stroke="#87a7be" fill="#202b36"><path d="M61 125 80 49l91 49-15 70z"/><path d="M73 124 103 37l87 46-28 88Z" fill="#283848"/></g>
 <path d="M85 133 133 31l86 46-44 91Z" fill="#182633" stroke="#aec7d9"/>
 <g transform="matrix(1 .53 -.45 .96 140 49)" stroke="#97c8e8" strokeWidth="2"><path d="M0 5l4 4 8-10M0 23l4 4 8-10M0 41l4 4 8-10M20 5h42M20 23h32M20 41h39"/></g>
 <path d="M52 131 126 83 221 134 146 181Z" fill="#21466b" stroke="#90c9fa"/>
 <path d="M52 131 57 137 146 185 146 181Z" fill="#132e49" stroke="#6795bc"/>
 <path d="M146 181 221 134v5l-75 46Z" fill="#1a3956" stroke="#70a1c7"/>
 <path d="m130 98 29 15-11 7-29-15Z" fill="#81bae9"/>
 <path d="M225 46h14m-7-7v14M29 89h12m-6-6v12" stroke="#81bae9"/>
 </svg>
}
export function Home({manager}:{manager:ProjectManager}){
 const [query,setQuery]=useState('')
 const visible=manager.items.filter(p=>(p.name+' '+(p.folder??'')).toLowerCase().includes(query.trim().toLowerCase()))
 return <div className="home">
 <div className="start">
 <div><h1>Open a project</h1>
 <p>Choose a local folder to start testing. Open another folder to work in a separate tab.</p>
 <button className="primary" onClick={manager.openFolder} disabled={manager.pending}><FolderOpen/>Open folder <kbd>Ctrl O</kbd></button></div>
 <FolderDrawing/>
 </div>
 <div className="recentHeading"><h2>Recent projects</h2>
 {manager.items.length>3&&<label className="search"><Search/><input type="search" placeholder="Find project" value={query} onChange={e=>setQuery(e.target.value)}/></label>}</div>
 {visible.length?visible.map(p=><button className="recent" key={p.id} onClick={()=>manager.visit(p.id)}><Folder/><span><b>{p.name}</b><small>{p.folder||'Local project'}</small></span>{p.open&&<small>Open</small>}<ArrowUpRight/></button>):<p className="empty">{query?'No matching projects.':'Folders you open will appear here.'}</p>}
 </div>
}
