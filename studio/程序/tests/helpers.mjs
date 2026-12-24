// Shared by the server tests. Not a test file itself.
import {request} from 'node:http'
// fetch() drops a custom Host header, so DNS-rebinding style requests use node:http directly.
export const raw=(port,path,headers,method='GET')=>new Promise((ok,bad)=>{const r=request({host:'127.0.0.1',port,path,method,headers},res=>{res.resume();ok(res.statusCode)});r.on('error',bad);r.end()})
// Opens the page the way the launcher does: a one-time link exchanged for an HttpOnly session cookie.
export async function enter(base,key){
 const r=await fetch(base+'/__enter-code',{method:'POST',headers:{Authorization:'Bearer '+key}})
 const {url}=await r.json()
 const e=await fetch(url,{redirect:'manual'})
 return {url,status:e.status,cookie:(e.headers.get('set-cookie')||'').split(';')[0],raw:e.headers.get('set-cookie')||''}
}
