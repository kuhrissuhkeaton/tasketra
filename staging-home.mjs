// Review-only build. Work in a temporary copy, leaving real app modules intact.
import { cpSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
if(process.env.BRANCH !== 'staging' || process.env.CONTEXT !== 'branch-deploy' || process.env.SITE_NAME !== 'tasketra-staging') throw Error('Expected private staging branch deploy')
const root = mkdtempSync(resolve('.review-'))
const put = (path, text) => writeFileSync(resolve(root,path),text)
try {
 cpSync('src',resolve(root,'src'),{recursive:true})
 put('index.html','<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Tasketra · Home preview</title><body style="margin:0"><div id="root"></div><script type="module" src="/preview.tsx"></script></body></html>')
 put('src/lib/auth-context.ts', 'export const useAuth=()=>({user:{display_name:"Alex Morgan",email:"alex@example.invalid",plan:"free"},logout:async()=>{location.reload()}})')
 put('src/next/useBilling.ts','export const useBilling=()=>null, clearBillingCache=()=>{}')
 put('src/lib/api.ts',`
 import {localISODate} from "../next/today"
 let tasks=[]
 export async function read(action?){
   const response=await fetch('/.netlify/functions/review',action?
     {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(action)}:{cache:'no-store'})
   if(!response.ok) throw Error('Review unavailable')
   const rows=await response.json()
   tasks=rows.map(({id,title,project_name,day_offset,completed})=>{
     const d=new Date()
     d.setDate(d.getDate()+Number(day_offset))
     return {title,project_name,id:String(id),project_id:'sample',status:completed?'done':'open',due_date:localISODate(d)}
   })
   return tasks
 }
 export const api={getMyToday:async()=>({tasks})}
 `)
 put('preview.tsx',`
 import {createRoot} from 'react-dom/client'
 import {HashRouter,Link,useLocation} from 'react-router-dom'
 import './src/next/next.css'
 import {Shell} from './src/next/Shell'
 import Home from './src/next/pages/Home'
 import {read} from './src/lib/api'
 import {useState,useEffect} from 'react'
 function Review(){
 const {pathname}=useLocation()
 const [tasks,setTasks]=useState([])
 const [epoch,setEpoch]=useState(0)
 const [error,setError]=useState(false)
 const [pending,setPending]=useState(true)
 useEffect(()=>{read().then(setTasks).catch(()=>setError(true)).finally(()=>setPending(false))},[])
 async function save(id?:string,done?:boolean){
   setPending(true)
   try {setTasks(await read(id?{id,done}:{reset:true}));setEpoch(x=>x+1);setError(false)}
   catch {setError(true)} finally {setPending(false)}
 }
 const task=tasks.find(t=>pathname==='/projects/sample/tasks/'+t.id)
 return <Shell>
 <div style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap',justifyContent:'space-between',marginBottom:16}}>
 <span className="nx-crumb">Private preview · Shared test data · Refresh to see team changes</span>
 <button className="nx-btn" disabled={pending} onClick={()=>{if(window.confirm("Reopen all six sample tasks for everyone in staging?")) save()}}>Reset sample tasks</button>
 </div>
 {error&&<p role="alert">Shared tasks unavailable. Reload to try again.</p>}
 {error?null:pending?<p role="status">Loading shared tasks…</p>:pathname==='/'?<Home key={epoch}/>:<section className="nx-card">
 <h1 className="nx-h1">{task?.title || "Home preview"}</h1>
 <p>{task?task.project_name+" · Due "+task.due_date:"This section is outside the Home review."}</p>
 {task&&<p><button disabled={pending||error} className="nx-btn nx-btn-lime" onClick={()=>save(task.id,task.status!=='done')}>{task.status==='done'?'Reopen task':'Mark complete'}</button></p>}
 <Link className="nx-btn" to="/">Back to Home</Link></section>}
 </Shell>}
 createRoot(document.getElementById('root')!).render(<HashRouter><Review/></HashRouter>)
 `)
 await build({root,configFile:false,envFile:false,publicDir:false,plugins:[react()],define:{'import.meta.env.VITE_HOME_PREVIEW':'"1"'},build:{outDir:resolve('staging-output'),emptyOutDir:true}})
} finally {rmSync(root,{recursive:true,force:true})}
