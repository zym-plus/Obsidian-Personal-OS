'use strict'
const {test} = require('node:test')
const assert=require('node:assert/strict')
const {EventEmitter} = require('node:events')
const Tasks=require('../../src/tasks')
function env(){
  const files=new Map(), folders=new Map([['每日记录',{children:[]}],['项目管理',{children:[]}]]),log=[], ensured=new Map(),events=[]
  const vault=Object.assign(new EventEmitter(),{
    getAbstractFileByPath(key){return files.get(key)||folders.get(key)},
    async createFolder(key){
      const folder={children:[]}
      folders.set(key,folder)
      folders.get(key.slice(0,key.lastIndexOf('/'))).children.push(folder)
    },
    async create(path,raw){
      assert(!files.has(path))
      const parent=folders.get(path.slice(0,path.lastIndexOf('/')))
      const f={path,raw,basename:path.split('/').pop().slice(0,-3),extension:'md',parent}
      files.set(path,f);parent.children.push(f)
      this.emit('create',f)
      return f
    },
    async read(f){return f.raw},
    async process(f,fn){f.raw=fn(f.raw);this.emit('modify',f);return f.raw}
  })
  const plugin={app:{vault,fileManager:{async renameFile(f,to){
    const before=f.path
    if(files.has(to))throw Error('exists')
    files.delete(before);files.set(to,f);f.path=to;f.basename=to.split('/').pop().slice(0,-3);vault.emit('rename',f,before)
  }}},refreshTasks:k=>events.push(k),registerEvent(){},store:{async ensureProject(k,name){ensured.set(k,name)}},log:async(...args)=>log.push(args)}
  const tasks=new Tasks(plugin)
  return {tasks,vault,files,ensured,log,events,plugin}
}
const tick=()=>new Promise(resolve=>setTimeout(resolve,365))
test('章节定位忽略围栏、属性、Obsidian 与 HTML 注释内标题',async()=>{
 const {tasks}=env()
 const lines=['---','goal: "<!--"','---','~~~js','## 工作记录','~~~','%%','## 工作记录','%%','<!--','## 工作记录','-->','## 工作记录','正文','### 段落','## 复盘']
 assert.deepEqual(tasks.sectionRange(lines,'工作记录'),{start:13,end:15})
 assert.deepEqual(tasks.sectionRange(lines,'任务清单'),{start:-1,end:16})
})
test('原文保存后立即刷新并双向传播，不重复解析未修改文件',async()=>{
 const {tasks,vault}=env();await tasks.init()
 const d=await tasks.day(),p=await tasks.create('测试项目')
 const t=(await tasks.add(p.id,'原任务')).tasks[0]
 await tasks.link(d.date,p.id,t.id)
 await vault.process(p.file,s=>s.replace('[ ] 原任务','[x] 已勾选'))
 const now=await tasks.refreshProject(p.id)
 assert.equal(tasks.days.get(d.date).tasks[0].done,true)
 assert.equal(tasks.days.get(d.date).tasks[0].text,'已勾选')
 assert.equal(await tasks.refreshProject(p.id),now)
 await vault.process(p.file,s=>s.replace('[x] 已勾选','[ ] 再次取消'))
 await tasks.refreshProject(p.id)
 assert.equal(tasks.days.get(d.date).tasks[0].done,false)
})
test('原生拆分与勾选紧接发生，拒绝父项并更新提示；变回叶任务后恢复',async()=>{
 const {tasks,vault}=env();await tasks.init()
 const d=await tasks.day(),p=await tasks.create('父子任务')
 const t=(await tasks.add(p.id,'待拆分')).tasks[0]
 await tasks.link(d.date,p.id,t.id)
 await vault.process(p.file,s=>s.replace('^'+t.id,'^'+t.id+'\n    - [ ] 子项'))
 await assert.rejects(tasks.toggle(d.date,t.id,true),/已拆分/)
 assert(tasks.days.get(d.date).tasks[0].refParent)
 await assert.rejects(tasks.toggle(p.id,t.id,true),/已拆分/)
 await vault.process(d.file,s=>s.replace('[ ] 待拆分','[x] 待拆分'))
 await tasks.day()
 assert(!tasks.projects.get(p.id).tasks[0].done)
 assert(!tasks.days.get(d.date).tasks[0].done)
 await vault.process(p.file,s=>s.replace(/\n    - .*子项.*/,''))
 await tasks.refreshProject(p.id)
 assert(!tasks.days.get(d.date).tasks[0].refParent)
 await tasks.toggle(d.date,t.id,true)
 assert(tasks.projects.get(p.id).tasks[0].done)
})
test('拒绝新的未闭合注释与误写已有未闭合章节，保留复盘和原任务',async()=>{
 const {tasks,vault}=env();await tasks.init()
 const d=await tasks.day()
 await tasks.writeSection(d.date,'复盘','独立复盘')
 for(const s of ['%% 未结束','<!-- 未结束']){
   await assert.rejects(tasks.add(d.date,s),/未闭合/)
   await assert.rejects(tasks.writeSection(d.date,'工作记录',s),/未闭合/)
 }
 await tasks.add(d.date,'记录行内代码 `%%`')
 await vault.process(d.file,s=>s.replace('## 工作记录','## 工作记录\n<!--'))
 const raw=d.file.raw
 await assert.rejects(tasks.writeSection(d.date,'工作记录','重写'),/未闭合/)
 assert.equal(d.file.raw,raw)
 assert(raw.includes('独立复盘'))
})
test('项目文件删除事件触发缺失派生并告知今日，普通任务不抹掉提示',async()=>{
 const {tasks,vault,events}=env();await tasks.init()
 const d=await tasks.day(),p=await tasks.create('删除事件')
 const t=(await tasks.add(p.id,'单任务')).tasks[0]
 await tasks.link(d.date,p.id,t.id)
 events.length=0
 vault.emit('delete',p.file)
 await tasks.queue
 assert(tasks.days.get(d.date).tasks[0].missing)
 assert(events.includes(d.date))
 await tasks.add(d.date,'普通任务')
 assert(tasks.days.get(d.date).tasks[0].missing)
})
