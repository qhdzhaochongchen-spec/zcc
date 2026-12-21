import { build } from 'vite'
import vue from '@vitejs/plugin-vue'
import { copyFile, readdir, unlink, lstat } from 'node:fs/promises'
import { resolve } from 'node:path'
const outDir = resolve(process.argv[2], 'ui')
import { createRequire } from 'node:module'
const localRequire = createRequire(import.meta.url)
const root=resolve(import.meta.dirname,'../..')
if(!['release/Zz','.test-runs/shell-stage','.test-runs/shell-check'].some(dir=>resolve(root,dir,'ui')===outDir))throw Error('Unexpected build destination')
const assets=resolve(outDir,'assets')
for(const dir of [resolve(outDir,'..'),outDir,assets]){
  const st=await lstat(dir).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(st?.isSymbolicLink())throw Error('Output links are not allowed')
}
// Old content hashes must not enter a subsequent installer.
for(const file of await readdir(assets).catch(e=>{if(e.code==='ENOENT')return [];throw e})){
  if(/^(?:(?:index|main|PriceStudio|codec\.worker)-[\w-]{8}\.(?:js|css)|zz-[\w-]{8}\.svg)$/.test(file))await unlink(resolve(assets,file))
}
await copyFile(resolve(localRequire.resolve('pngjs/package.json'),'../LICENSE'),resolve(process.argv[2],'pngjs-LICENSE.txt'))
await build({
  root: import.meta.dirname,
  plugins: [vue()],
  build: { outDir, emptyOutDir: false, assetsInlineLimit: 0 },
})
await copyFile(resolve(import.meta.dirname, '../../src/main/lab.html'), resolve(outDir, 'lab.html'))
