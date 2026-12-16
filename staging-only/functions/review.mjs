import { getDatabase } from '@netlify/database'
let database
const reply = (body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
export default async function review(request,context){
  const origin='https://staging--tasketra-staging.netlify.app'
  if(context.site.name!=='tasketra-staging' || new URL(request.url).origin!==origin) return reply(null,404)
  if(!['GET','POST'].includes(request.method)) return reply(null,405)
  let action
  if(request.method==='POST'){
    if(request.headers.get('origin')!==origin || request.headers.get('content-type')!=='application/json') return reply(null,403)
    action=await request.json().catch(()=>null)
    if(action?.reset!==true && !(typeof action?.id==='string' && /^[1-6]$/.test(action.id) && typeof action.done==='boolean')) return reply(null,400)
  }
  try{
    const db=database ??= getDatabase()
    if(action?.reset===true) await db.sql`UPDATE review_home_tasks SET completed=false WHERE completed`
    else if(action) await db.sql`UPDATE review_home_tasks SET completed=${action.done} WHERE id=${Number(action.id)}`
    const rows=await db.sql`SELECT id,title,project_name,day_offset,completed FROM review_home_tasks ORDER BY id`
    if(rows.length!==6) return reply(null,503)
    return reply(rows)
  }catch(error){
    console.error('Review database unavailable',error?.code || error?.name)
    return reply(null,503)
  }
}
