'use strict'
// Independent integration fixture. Filesystem and product logic are real;
// Obsidian TFile, callbacks, and Finder Trash are provided by this harness.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises'),path=require('path'),{EventEmitter}=require('node:events')
const {execFile}=require('node:child_process'),run=require('node:util').promisify(execFile)
const Tasks=require('../src/tasks')
const AssetStore=require('../src/assetStore')

async function fixture(t){
 const root=await fs.mkdtemp(path.join(__dirname,'独立审查-')),base=path.join(root,'Obsidian Vault')
 const abs=rel=>path.join(base,rel),backup=path.join(root,'开发源码','backup.py')
 for(const dir of ['全部资产','项目管理','每日记录','系统','.obsidian/plugins/personal-os'])await fs.mkdir(abs(dir),{recursive:true})
 await fs.mkdir(path.dirname(backup))
 await fs.copyFile(path.resolve(__dirname,'../src/backup.py'),backup)
 const cli=async(...args)=>JSON.parse((await run('/usr/bin/python3',[backup,...args])).stdout)
 const db=await new AssetStore(base).init()
 const map=new Map(), vault=Object.assign(new EventEmitter(),{
   getAbstractFileByPath(p){return map.get(p)},
   async createFolder(p){await fs.mkdir(abs(p));map.set(p,{children:[]})},
   async create(p,s){
     await fs.writeFile(abs(p),s,{flag:'wx'})
     const f={path:p,basename:path.basename(p,'.md'),extension:'md',parent:true}
     map.set(p,f);return f
   },
   async process(f,change){await fs.writeFile(abs(f.path),change(await this.read(f)))},
   async read(f){return fs.readFile(abs(f.path),'utf8')}
 })
 const app={vault}, plugin={base,app,store:{db,ensureProject:async(id,name)=>db.folder(name,null,id)},
   snapshot:()=>cli('snapshot'),refreshTasks(){},refreshAssets(){},registerEvent(){},
   log:async(name,info)=>fs.appendFile(abs('系统/操作.jsonl'),JSON.stringify({name,info})+'\n')}
 const tasks=plugin.tasks=new Tasks(plugin)
 await tasks.init()
 t.after(()=>fs.rm(root,{recursive:true,force:true}))
 return {root,base,db,tasks,plugin,cli,abs,vault}
}

test('实盘跨组件：项目引用、跨日冻结、单一文件、别名、快照回滚、停用插件可读性',async t=>{
 const {db,tasks,cli,abs,vault}=await fixture(t)
 tasks.today=()=>'2026-09-04'
 const p=await tasks.create('审查项目','验证真实文件'),d=await tasks.day()
 const a=await db.note('审查资料','f-dl','原始内容')
 await db.link(a.id,p.id)
 await db.link(a.id,p.id)
 assert.equal(db.list(p.id).length,1)
 assert.equal(db.list('f-dl')[0].id,db.list(p.id)[0].id)
 assert.equal((await fs.readdir(abs('全部资产'))).length,1)
 const task=(await tasks.add(p.id,'原始任务')).tasks[0]
 await tasks.link(d.date,p.id,task.id)
 await tasks.toggle(d.date,task.id,true)
 const previous=await vault.read(d.file)
 assert(previous.includes('[x] 原始任务'))
 assert((await vault.read(p.file)).includes('[x] 原始任务'))
 const initial=await cli('snapshot')
 tasks.today=()=>'2026-09-05'
 await tasks.day()
 await db.rename(a.id,'全部资产/已改名.md',(from,to)=>fs.rename(abs(from),abs(to)))
 assert.equal(db.list('f-dl')[0].path,db.list(p.id)[0].path)
 await db.unlink(a.id,p.id)
 await tasks.edit(p.id,task.id,'第二天')
 await tasks.toggle(p.id,task.id,false)
 assert.equal(await vault.read(d.file),previous)
 assert.equal(await fs.readFile(abs('全部资产/已改名.md'),'utf8'),'原始内容')
 const restored=await cli('restore',initial.id)
 const read=rel=>fs.readFile(path.join(restored.destination,'Obsidian Vault',rel),'utf8')
 const asset=JSON.parse(await read('系统/资产索引.json')).assets[a.id]
 assert.deepEqual(asset.folders,['f-dl',p.id])
 assert.equal(await read(asset.path),'原始内容')
 assert((await read(p.file.path)).includes('[x] 原始任务'))
 assert.equal(await read(d.file.path),previous)
 assert((await vault.read(p.file)).includes('[ ] 第二天'))
})
test('导入故障：关联持久化出错，源文件回收次数必须为零',async t=>{
 const {root,db}=await fixture(t),src=path.join(root,'样本.txt')
 await fs.writeFile(src,'受保护的内容')
 const disk=db.save
 db.save=async()=>{throw Error('模拟只读索引')}
 let calls=0
 await assert.rejects(db.importFile(src,'f-dl',async()=>{calls++}),/只读索引/)
 db.save=disk
 assert.equal(calls,0)
 assert.equal(await fs.readFile(src,'utf8'),'受保护的内容')
 assert.equal(db.list('f-dl').length,0)
})
test('两份索引实例，拒绝让过期版本覆盖较新关联',async t=>{
 const {base,db}=await fixture(t)
 const other=await new AssetStore(base).init()
 const a=await db.note('文档','f-dl','内容')
 await assert.rejects(other.folder('过期修改'),/其他进程|更新|版本/)
 const reloaded=await new AssetStore(base).init()
 assert.equal(reloaded.list('f-dl')[0].id,a.id)
})
test('导入顺序与重复检测：回收回调内检查磁盘目标和关联，重复文件不回收',async t=>{
 const {root,db,abs}=await fixture(t)
 const src=path.join(root,'同名.txt'),copy=path.join(root,'副本.txt')
 await fs.writeFile(src,'abc')
 await fs.copyFile(src,copy)
 let calls=0
 const trash=async p=>{
   const records=Object.values(JSON.parse(await fs.readFile(db.index,'utf8')).assets)
   assert.equal(records.length,1)
   assert.deepEqual(records[0].folders,['f-dl'])
   assert((await fs.readFile(abs(records[0].path))).equals(await fs.readFile(p)))
   await fs.rename(p,path.join(root,'模拟回收站'))
   calls++
 }
 const a=await db.importFile(src,'f-dl',trash)
 const b=await db.importFile(copy,'f-net',trash)
 assert.equal(calls,1)
 assert.equal(a.id,b.id)
 assert.equal(await fs.readFile(copy,'utf8'),'abc')
})

// Load the production action module in a separate context with an automated
// confirmation and without requiring an installed Obsidian renderer.
function actions(accepted){
 class Modal{
   constructor(){
     this.contentEl={createEl:()=>({style:{}}),createDiv:()=>({createEl:(_,opt)=>{
       const btn={}
       if(opt.cls==='mod-cta')this.ok=btn
       return btn
     }})}
   }
   setTitle(){}
   open(){if(accepted)this.ok.onclick();else this.close()}
   close(){this.onClose()}
 }
 const fake={exports:{}}
 const code=require('node:fs').readFileSync(path.join(__dirname,'../src/actions.js'),'utf8')
 new Function('module','require',code)(fake,key=>key==='obsidian'?{Notice:class{},Modal}:require(key))
 return fake.exports
}
test('AI 拒绝删除、任意方法、历史覆写、隐式回收、额外目录 ID 和错误布尔类型',async t=>{
 const {tasks}=await fixture(t)
 const {validate}=actions(true)
 for(const [op,args] of [
   ['removeFolder',['f-dl']],['__proto__',[]],['constructor',[]],['unlink',['a-id']],
   ['folder',['名字',null,'p-existing']],['importFile',['/tmp/no',null,'trash']],
   ['toggle',[tasks.today(),'x','false']],['edit',['2000-01-01','x','历史改写']]
 ])assert.throws(()=>validate([{op,args}],tasks.today()))
})
test('AI 取消、确认、读回进度、重复执行拒绝、失败中止、恢复批次前实盘状态',async t=>{
 const {plugin,abs,cli,db,tasks}=await fixture(t)
 const request=ops=>fs.writeFile(abs('系统/操作请求.json'),JSON.stringify(ops))
 const result=async()=>JSON.parse(await fs.readFile(abs('系统/操作结果.json'),'utf8'))
 const submit=actions(true).applyBatch
 const d=await tasks.day()
 const good=[{op:'note',args:['核验记录','f-dl','这是原始记录']},{op:'add',args:[d.date,'今日完成核验']}]
 await request(good)
 await actions(false).applyBatch(plugin)
 assert.deepEqual(await cli('list'),[])
 await submit(plugin)
 assert.equal((await result()).status,'已完成')
 await assert.rejects(submit(plugin),/已经提交|重复/)
 assert.equal(db.list('f-dl').length,1)
 assert.equal(tasks.days.get(d.date).tasks.length,1)
 await request([{op:'note',args:['错误前','f-dl']},{op:'link',args:['a-missing','f-net']},{op:'note',args:['错误后']}])
 await assert.rejects(submit(plugin))
 const last=await result()
 assert.equal(last.status,'中止')
 assert.equal(last.results.length,1)
 assert.equal(db.list('all').length,2)
 const recovered=await cli('restore',last.snapshot)
 const folder=path.join(recovered.destination,'Obsidian Vault')
 const original=await new AssetStore(folder).init()
 assert.equal(original.list('all').length,1)
 assert.equal(await fs.readFile(path.join(folder,original.list('f-dl')[0].path),'utf8'),'这是原始记录')
 assert((await fs.readFile(path.join(folder,d.file.path),'utf8')).includes('今日完成核验'))
})
