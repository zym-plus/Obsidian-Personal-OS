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
test('未闭合代码块后重新编辑工作记录应保留独立复盘',async()=>{
 const {tasks}=env();await tasks.init()
 const d=await tasks.day()
 await tasks.writeSection(d.date,'复盘','不可丢失的独立内容')
 try{await tasks.writeSection(d.date,'工作记录','草稿\n~~~js\nlet x=1')}catch{}
 await tasks.writeSection(d.date,'工作记录','重写草稿')
 assert(d.file.raw.includes('不可丢失的独立内容'))
 assert.equal(tasks.readSection(d.date,'复盘'),'不可丢失的独立内容')
})
test('已取消引用的任务，300ms 内点击不可再改原项目',async()=>{
 const {tasks,vault}=env();await tasks.init()
 const d=await tasks.day(),p=await tasks.create('项目')
 const [t]=(await tasks.add(p.id,'测试任务')).tasks
 await tasks.link(d.date,p.id,t.id)
 await vault.process(d.file,s=>s.replace(' <!-- ref:'+p.id+' -->',''))
 try{await tasks.toggle(d.date,t.id,true)}catch{}
 assert.equal(tasks.projects.get(p.id).tasks[0].done,false)
})
test('删除项目任务后，今日新增普通任务应保留缺失提示',async()=>{
 const {tasks}=env();await tasks.init()
 const d=await tasks.day(),p=await tasks.create('项目')
 const [t]=(await tasks.add(p.id,'测试任务')).tasks
 await tasks.link(d.date,p.id,t.id)
 await tasks.remove(p.id,t.id)
 assert(tasks.days.get(d.date).tasks[0].missing)
 await tasks.add(d.date,'普通任务')
 assert(tasks.days.get(d.date).tasks[0].missing)
})
test('原生新建的隐藏注释复选框不应计入正式任务',async()=>{
 const {tasks,vault}=env();await tasks.init()
 const p=await tasks.create('项目')
 await vault.process(p.file,s=>s.replace('## 任务清单','## 任务清单\n%%\n- [x] 隐藏注释\n%%\n<!--\n- [ ] 说明\n-->'))
 await tick()
 assert.equal(tasks.projects.get(p.id).tasks.length,0)
})
test('原生剪切遗漏的引用与新任务同批保存，仍能显示失联',async()=>{
 const {tasks,vault}=env();await tasks.init()
 const d=await tasks.day(),p=await tasks.create('项目')
 const [t]=(await tasks.add(p.id,'测试任务')).tasks
 await tasks.link(d.date,p.id,t.id)
 await tasks.remove(p.id,t.id)
 await vault.process(d.file,s=>s.replace('## 今日任务','## 今日任务\n- [ ] 新任务'))
 await tick()
 assert(tasks.days.get(d.date).tasks.find(v=>v.id===t.id).missing)
})
test('任务区有未闭合代码块时应拒绝写入或确保新增任务可见',async()=>{
 const {tasks,vault}=env();await tasks.init()
 const p=await tasks.create('项目')
 await vault.process(p.file,s=>s.replace('## 任务清单','## 任务清单\n~~~js\n'))
 try{await tasks.add(p.id,'新任务')}catch{return}
 assert(tasks.projects.get(p.id).tasks.some(t=>t.text==='新任务'))
})
test('已引用叶任务变成父任务后，今日不应允许勾选父任务',async()=>{
 const {tasks,vault}=env();await tasks.init()
 const d=await tasks.day(),p=await tasks.create('项目')
 const [t]=(await tasks.add(p.id,'原始叶子')).tasks
 await tasks.link(d.date,p.id,t.id)
 await vault.process(p.file,s=>s.replace('^'+t.id,'^'+t.id+'\n    - [ ] 子任务'))
 await tick()
 assert(tasks.projects.get(p.id).tasks[0].parent)
 try{await tasks.toggle(d.date,t.id,true)}catch{}
 assert.equal(tasks.projects.get(p.id).tasks[0].done,false)
})
test('编辑原生多行目标，不能留下破损 YAML',async()=>{
 const {tasks,vault}=env();await tasks.init()
 const p=await tasks.create('项目')
 await vault.process(p.file,s=>s.replace('goal: ""','goal: |-\n  一行\n  二行'))
 await tick()
 try{await tasks.update(p.id,{goal:'新的目标'})}catch{return}
 assert(!p.file.raw.includes('goal: "新的目标"\n  一行'))
})
test('原生编辑同日任务从未引用变为引用，300ms 内勾选不能仅改日记',async()=>{
 const {tasks,vault}=env();await tasks.init()
 const d=await tasks.day(),p=await tasks.create('项目')
 const [t]=(await tasks.add(p.id,'项目任务')).tasks
 await vault.process(d.file,s=>s.replace('## 今日任务','## 今日任务\n- [ ] 本地任务 ^'+t.id))
 await tick()
 await vault.process(d.file,s=>s.replace('本地任务','项目任务 <!-- ref:'+p.id+' -->'))
 try{await tasks.toggle(d.date,t.id,true)}catch{return}
 assert.equal(tasks.projects.get(p.id).tasks[0].done,tasks.days.get(d.date).tasks[0].done)
})
