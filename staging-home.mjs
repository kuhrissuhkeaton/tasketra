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
 export const tasks=[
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
 export const api={getMyToday:async()=>({tasks})}
 `)
 put('preview.tsx',`
 import {createRoot} from 'react-dom/client'
 import {HashRouter,Link,useLocation} from 'react-router-dom'
 import './src/next/next.css'
 import {Shell} from './src/next/Shell'
 import Home from './src/next/pages/Home'
 import {tasks} from './src/lib/api'
 function Review(){
 const {pathname}=useLocation()
 const task=tasks.find(t=>pathname==='/projects/sample/tasks/'+t.id)
 return <Shell>
 <p className="nx-crumb" style={{marginBottom:16}}>Private preview · Sample data</p>
 {pathname==='/'?<Home/>:<section className="nx-card">
 <h1 className="nx-h1">{task?.title || "Home preview"}</h1>
 <p>{task?task.project_name+" · Due "+task.due_date:"This section is outside the Home review."}</p>
 <Link className="nx-btn nx-btn-lime" to="/">Back to Home</Link></section>}
 </Shell>}
 createRoot(document.getElementById('root')!).render(<HashRouter><Review/></HashRouter>)
 `)
 await build({root,configFile:false,envFile:false,publicDir:false,plugins:[react()],define:{'import.meta.env.VITE_HOME_PREVIEW':'"1"'},build:{outDir:resolve('staging-output'),emptyOutDir:true}})
} finally {rmSync(root,{recursive:true,force:true})}
