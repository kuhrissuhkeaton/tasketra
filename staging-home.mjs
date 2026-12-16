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
 export const seed=[
 ["Confirm the clinic floor plan","Clinic construction",-2],
 ["Review the launch checklist","Customer portal",0],
 ["Send the weekly sponsor update","Clinic construction",0],
 ["Confirm workshop facilitators","Leadership summit",1],
 ["Review the accessibility audit","Customer portal",3],
 ["Approve the signage proof","Clinic construction",5]
 ].map(([title,project_name,n],i)=>{
 const d=new Date();d.setDate(d.getDate()+Number(n))
 return {title,project_name,id:String(i+1),project_id:"sample",status:"open",due_date:localISODate(d)}
 })
 const database = new Promise<IDBDatabase>((resolve,reject)=>{
   const req=indexedDB.open("tasketra-review-v1",1)
   req.onupgradeneeded=()=>req.result.createObjectStore("completed")
   req.onsuccess=()=>resolve(req.result)
   req.onerror=()=>reject(req.error)
 })
 export async function change(id?:string,done=true){
   const db=await database
   return new Promise<void>((resolve,reject)=>{
     const tx=db.transaction("completed","readwrite")
     const store=tx.objectStore("completed")
     if(!id) store.clear()
     else if(done) store.put(true,id)
     else store.delete(id)
     tx.oncomplete=()=>resolve()
     tx.onabort=()=>reject(tx.error)
   })
 }
 export async function read(){
   const db=await database
   return new Promise<typeof seed>((resolve,reject)=>{
     const req=db.transaction("completed").objectStore("completed").getAllKeys()
     req.onsuccess=()=>resolve(seed.map(t=>req.result.includes(t.id)?{...t,status:"done"}:t))
     req.onerror=()=>reject(req.error)
   })
 }
 export const api={getMyToday:async()=>({tasks:await read()})}
 `)
 put('preview.tsx',`
 import {createRoot} from 'react-dom/client'
 import {HashRouter,Link,useLocation} from 'react-router-dom'
 import './src/next/next.css'
 import {Shell} from './src/next/Shell'
 import Home from './src/next/pages/Home'
 import {read,change,seed} from './src/lib/api'
 import {useState,useEffect} from 'react'
 function Review(){
 const {pathname}=useLocation()
 const [tasks,setTasks]=useState(seed)
 const [epoch,setEpoch]=useState(0)
 const [error,setError]=useState(false)
 const [pending,setPending]=useState(true)
 useEffect(()=>{read().then(setTasks).catch(()=>setError(true)).finally(()=>setPending(false))},[])
 async function save(id?:string,done?:boolean){
   setPending(true)
   try {await change(id,done);setTasks(await read());setEpoch(x=>x+1);setError(false)}
   catch {setError(true)} finally {setPending(false)}
 }
 const task=tasks.find(t=>pathname==='/projects/sample/tasks/'+t.id)
 return <Shell>
 <div style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap',justifyContent:'space-between',marginBottom:16}}>
 <span className="nx-crumb">Private preview · Sample data on this device</span>
 <button className="nx-btn" disabled={pending} onClick={()=>save()}>Reset sample tasks</button>
 </div>
 {error&&<p role="alert">Sample storage unavailable. Allow site storage and reload.</p>}
 {pathname==='/'?<Home key={epoch}/>:<section className="nx-card">
 <h1 className="nx-h1">{task?.title || "Home preview"}</h1>
 <p>{task?task.project_name+" · Due "+task.due_date:"This section is outside the Home review."}</p>
 {task&&<p><button disabled={pending||error} className="nx-btn nx-btn-lime" onClick={()=>save(task.id,task.status!=='done')}>{task.status==='done'?'Reopen task':'Mark complete'}</button></p>}
 <Link className="nx-btn" to="/">Back to Home</Link></section>}
 </Shell>}
 createRoot(document.getElementById('root')!).render(<HashRouter><Review/></HashRouter>)
 `)
 await build({root,configFile:false,envFile:false,publicDir:false,plugins:[react()],define:{'import.meta.env.VITE_HOME_PREVIEW':'"1"'},build:{outDir:resolve('staging-output'),emptyOutDir:true}})
} finally {rmSync(root,{recursive:true,force:true})}
