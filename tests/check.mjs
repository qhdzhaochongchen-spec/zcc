import {spawnSync} from 'node:child_process'
import {readdirSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
const root=resolve(import.meta.dirname,'..')
mkdirSync(resolve(root,'验收'),{recursive:true})
let ok=0,failed=[]
const suites = [
  'account-layout-storage.mjs',
  'batch-profiles.mjs',
  'group-transfer.mjs',
  'page-load-status.mjs',
  'page-tool.mjs',
  'session-restore.mjs',
  'workspace-tabs.mjs',
]
for(const file of suites.filter(n=>readdirSync(import.meta.dirname).includes(n))){
 const result=spawnSync(process.execPath,[resolve(import.meta.dirname,file)],{cwd:root,encoding:'utf8',timeout:100000,windowsHide:true})
 if(result.status!==0){
   failed.push(file)
   console.error('FAIL '+file,(result.stdout+result.stderr).split('\n').filter(s=>s.length<340).slice(0,13).join('\n'),result.error?.message||'')
 }else {ok++;console.log('PASS '+file)}
}
console.log(ok+' suites passed, '+failed.length+' failed')
if(!ok||failed.length)process.exitCode=1
