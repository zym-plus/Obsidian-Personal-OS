const {test}=require('node:test'),assert=require('node:assert/strict'),f=require('node:fs/promises'),p=require('node:path')
const Store=require('../../src/assetStore')
async function env(t){
 const dir=await f.mkdtemp(p.join(__dirname,'资产-'))
 t.after(()=>f.rm(dir,{force:true,recursive:true}))
 const base=p.join(dir,'测试库')
 for(const d of ['系统','全部资产'])await f.mkdir(p.join(base,d),{recursive:true})
 const db=await new Store(base).init()
 const file=async(name,text)=>{const src=p.join(dir,name);await f.writeFile(src,text);return src}
 const entry=async path=>{const s=await f.stat(db.abs(path));return {path,size:s.size,mtime:s.mtimeMs}}
 return {base,dir,db,file,entry}
}
test('A1 已注册为外部入口的资料再次拖入时，不可留下失效关联',async t=>{
 const {dir,db,file}=await env(t)
 const src=await file('外部原件.txt','外部管理中的活跃文件')
 await db.external(src,'f-net')
 try{await db.importFile(src,'f-dl',s=>f.rename(s,p.join(dir,'模拟回收')))}catch(e){assert.match(e.message,/外部|原址|复制|入口|保留/)}
 const [previous]=db.list('f-net')
 assert.equal(await f.readFile(db.abs(previous.path),'utf8'),'外部管理中的活跃文件')
})
test('A2 缺失目录或过期项目视图不应返回全部资产',async t=>{
 const {db}=await env(t)
 await db.note('其他文件','f-net')
 await db.removeFolder('f-dl')
 assert.equal(db.list('f-dl').length,0)
})
test('A3 在 Finder 先移除旧文件再将另一份已关联文件改成旧文件名，按文件身份保留新文件的关联',async t=>{
 const {db,dir,entry}=await env(t)
 const a=await db.note('甲','f-net','甲原文'),b=await db.note('乙','f-dl','乙的正文')
 const target=a.path
 await f.rename(db.abs(a.path),p.join(dir,'待恢复甲'))
 await f.rename(db.abs(b.path),db.abs(target))
 await db.reconcile([await entry(target)],[],true)
 assert.equal(db.list('f-dl')[0].path,target)
 assert(db.list('f-net')[0].missing)
})
test('A4 同一文件在外部改名后，先收到新建事件，后收到旧文件删除事件，原关联应跟随',async t=>{
 const {db,entry}=await env(t)
 const x=await db.note('资料','f-net','正文')
 const target='全部资产/新名称.md',original=x.path
 await f.rename(db.abs(original),db.abs(target))
 await db.reconcile([await entry(target)])
 await db.reconcile([],[original])
 await db.reconcile([await entry(target)],[],true)
 assert.equal(db.list('f-net')[0].path,target)
 assert.equal(db.list('all').length,1)
})
test('A5 字节完全相同但格式用途不同的资产不应被静默互换扩展名',async t=>{
 const {db,file}=await env(t)
 await db.importFile(await file('原始.txt','a,b,c'),'f-net')
 const x=await db.importFile(await file('表格.csv','a,b,c'),'f-dl')
 assert(x.path.endsWith('.csv'))
})
function ui(db,opts={}){
 const code=require('node:fs').readFileSync(require.resolve('../../src/assets'),'utf8')
 const mod={exports:{}},sent=[]
 class Notice{constructor(text){sent.push(text)} hide(){} setMessage(){}}
 new Function('module','require',code)(mod,key=>key==='obsidian'?{Notice}:key==='electron'?{shell:opts.shell||{}}:key==='./assetStore'?Store:require(key))
 const plugin={app:{vault:{adapter:{getBasePath:()=>db.base},getAbstractFileByPath(){}}},refreshAssets(){},snapshot:opts.snapshot||(()=>{})}
 const manager=new mod.exports(plugin)
 manager.db=db
 return {manager,sent}
}
test('A6 已登记外部工程内的文件，拖入专题不应移动工程内原件',async t=>{
 const {dir,db,file}=await env(t)
 await f.mkdir(p.join(dir,'外部工程'))
 await db.external(p.join(dir,'外部工程'),'f-net')
 const src=await file('外部工程/README.md','说明')
 const {manager}=ui(db,{shell:{trashItem:s=>f.rename(s,p.join(dir,'模拟回收'))}})
 await manager.importPaths([src],'f-dl',false)
 assert.equal(await f.readFile(src,'utf8'),'说明')
})
test('A7 批量拖入前置快照失败时保留所有原件且不新增关联',async t=>{
 const {db,file}=await env(t),paths=[await file('a.txt','甲'),await file('b.txt','乙')]
 const {manager}=ui(db,{snapshot:async()=>{throw Error('模拟失效')}})
 await assert.rejects(manager.importPaths(paths,'f-net',false))
 assert.deepEqual(await Promise.all(paths.map(x=>f.readFile(x,'utf8'))),['甲','乙'])
 assert.equal(db.list('f-net').length,0)
})
test('A8 Option 拖入与回收调用报错均不得丢失源数据',async t=>{
 const {db,file}=await env(t),a=await file('a.txt','甲'),b=await file('b.txt','乙')
 let attempts=0
 const {manager,sent}=ui(db,{shell:{trashItem:()=>{attempts++;throw Error('模拟回收失败')}}})
 await manager.importPaths([a],'f-net',true)
 await manager.importPaths([b],'f-net',false)
 assert.equal(attempts,1)
 assert(sent.length>0)
 assert.equal(await f.readFile(a,'utf8'),'甲')
 assert.equal(await f.readFile(b,'utf8'),'乙')
 assert.equal(db.list('f-net').length,2)
})
test('A9 缺失记录路径被同名文件占用时，不能打开其他文件',async t=>{
 const {db,dir,file}=await env(t)
 const a=await db.importFile(await file('资料.txt','甲'),'f-dl')
 await f.rename(db.abs(a.path),p.join(dir,'迁出的文件'))
 await db.reconcile([],[a.path])
 await f.writeFile(db.abs(a.path),'无关的新文档')
 let opened=0
 const {manager}=ui(db,{shell:{openPath(){opened++}}})
 try{await manager.open(a)}catch{}
 await db.queue
 assert.equal(opened,0)
})
