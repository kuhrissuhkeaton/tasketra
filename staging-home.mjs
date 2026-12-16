// Review-only build. Work in a temporary copy, leaving real app modules intact.
import { cpSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
if(process.env.BRANCH !== 'staging' || process.env.CONTEXT !== 'branch-deploy' || process.env.SITE_NAME !== 'tasketra-staging') throw Error('Expected private staging branch deploy')
const root = mkdtempSync(resolve('.review-'))
const put = (path, text) => writeFileSync(resolve(root,path),text)
try {
 cpSync('src',resolve(root,'src'),{recursive:true})
 cpSync('staging-only/workspace-api.ts', resolve(root,'src/lib/api.ts'))
 cpSync('staging-only/workspace-preview.tsx', resolve(root,'preview.tsx'))
 put('index.html','<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Tasketra · Workspace preview</title><body style="margin:0"><div id="root"></div><script type="module" src="/preview.tsx"></script></body></html>')
 put('src/lib/auth-context.ts', 'const user={id:"sample-alex",display_name:"Alex Morgan",email:"alex@example.invalid",plan:"free"}; export const useAuth=()=>({user,logout:async()=>{location.reload()}})')
 put('src/next/useBilling.ts','export const useBilling=()=>null, clearBillingCache=()=>{}')
 const reportsPath = 'src/next/pages/Reports.tsx'
 const reports = readFileSync(resolve(root,reportsPath),'utf8')
 put(reportsPath,reports
   .replace('const paused = user?.plan === "paused";','const paused = true;')
   .replace('Your account is paused, so reports cannot be emailed until you subscribe. You can still download or copy them.','Email delivery is disabled in this preview. You can still download or copy your report.'))
 await build({root,configFile:false,envFile:false,publicDir:false,plugins:[react()],define:{'import.meta.env.VITE_HOME_PREVIEW':'"1"'},build:{outDir:resolve('staging-output'),emptyOutDir:true}})
} finally {rmSync(root,{recursive:true,force:true})}
