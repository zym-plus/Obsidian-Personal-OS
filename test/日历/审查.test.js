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
const CalendarData=require('../../src/taskCalendar')
const fs=require('node:fs')
class El{
 constructor(o={}){this.children=[];this.options=this.children;this.value=o.value;this.dataset={};this.attr={...o.attr};this.classList=new Set()}
 createEl(tag,opts){const el=new El(opts);this.children.push(el);return el}
 createSpan(o){return this.createEl('span',o)}
 createDiv(o){return this.createEl('div',o)}
 setAttribute(k,v){this.attr[k]=v}
 empty(){this.children.length=0}
 setText(s){this.text=s}
 toggleClass(k,b){if(b)this.classList.add(k);else this.classList.delete(k)}
 addClass(k){this.classList.add(k)}
 focus(){}
}
class Modal{
 constructor(){this.contentEl=new El();this.modalEl=new El()}
 setTitle(s){this.title=s}
 close(){this.onClose()}
}
const fake={exports:{}}
new Function('module','require',fs.readFileSync(require.resolve('../../src/uiCalendar'),'utf8'))(fake,k=>k==='obsidian'?{Modal,Notice:class{},setIcon(){}}:require(k))
const Calendar=fake.exports
async function fixture(t,now='2024-02-29'){
 const e=env(),{tasks,plugin}=e,cleanup=[],events=[],calls=[]
 plugin.tasks=tasks;tasks.today=()=>now
 plugin.register=f=>cleanup.push(f)
 plugin.calendarChanged=d=>events.push(d)
 plugin.calendarDay=d=>calls.push(['day',d])
 plugin.period=(a,b)=>calls.push(['period',a,b])
 plugin.app.workspace=Object.assign(new EventEmitter(),{getLeavesOfType(){return []}})
 await tasks.init()
 const calendar=new CalendarData(plugin)
 t.after(()=>cleanup.forEach(f=>f()))
 return {...e,calendar,events,calls,ws:plugin.app.workspace,setNow:d=>now=d}
}
test('跨年周、闰日、跨月翻页及极限日期不溢出',async t=>{
 const {plugin,calls}=await fixture(t)
 const c=new Calendar(plugin,'2024-01-31');c.onOpen()
 c.shift(1);assert.equal(c.cursor,'2024-02-29')
 c.mode='month';assert.deepEqual(c.bounds(),['2024-02-01','2024-02-29'])
 c.mode='week';c.go('2023-01-01');assert.deepEqual(c.bounds(),['2022-12-26','2023-01-01'])
 c.go('2024-12-31');assert.deepEqual(c.bounds(),['2024-12-30','2025-01-05'])
 c.go('9999-12-31');assert.equal(c.bounds()[1],'9999-12-31')
 c.go('0001-01-01');assert.equal(c.bounds()[0],'0001-01-01')
 assert.equal(calls.length,0)
})
test('自选跨年逆向点选自动整理，空区间不提交，双击提交一次',async t=>{
 const {plugin,calls}=await fixture(t)
 const c=new Calendar(plugin,'2024-12-31');c.onOpen();c.buttons.range.onclick()
 c.choose('2025-01-03');await c.commit();assert.equal(calls.length,0)
 c.choose('2024-12-29');assert.deepEqual(c.bounds(),['2024-12-29','2025-01-03'])
 await Promise.all([c.commit(),c.commit()]);assert.deepEqual(calls,[['period','2024-12-29','2025-01-03']])
})
test('跨午夜重新渲染时今天标记应跟随系统日，游标仍由用户控制',async t=>{
 const {plugin,setNow}=await fixture(t)
 const c=new Calendar(plugin);c.onOpen();setNow('2024-03-01');c.render()
 assert.equal(c.cursor,'2024-02-29')
 assert.equal(c.grid.children.find(e=>e.attr['aria-current']==='date')?.dataset.date,'2024-03-01')
})
test('浏览空白区间不创建日记，历史任务不写入 ID，隐藏注释不计数',async t=>{
 const {tasks,calendar,files,vault}=await fixture(t)
 const d=await tasks.day('2024-02-26')
 d.file.raw='# 旧日记\n## 今日任务\n- [x] 老任务\n%%\n- [ ] 隐藏行\n%%\n## 工作记录\n真实记录\n## 复盘\n复盘文字'
 const expected=d.file.raw
 vault.process=vault.create=()=>{throw Error('禁止写入')}
 assert.deepEqual(calendar.dates('2024-02-26','2024-02-26'),['2024-02-26'])
 assert.equal(await calendar.read('2024-02-27'),null)
 const item=await calendar.read(d.date)
 assert.equal(item.tasks.length,1);assert.equal(item.work,'真实记录');assert.equal(item.review,'复盘文字')
 assert.equal(d.file.raw,expected);assert.equal(files.size,1)
})
test('同一任务跨年引用，项目改名及取消勾选不回写历史，未保存项目内容可预览',async t=>{
 const {tasks,calendar,setNow,ws}=await fixture(t,'2025-12-31')
 const p=await tasks.create('验收'),task=(await tasks.add(p.id,'初名')).tasks[0]
 const old=await tasks.day();await tasks.link(old.date,p.id,task.id);await tasks.toggle(old.date,task.id,true)
 const oldRaw=old.file.raw
 setNow('2026-01-01')
 const now=await tasks.day();await tasks.link(now.date,p.id,task.id);await tasks.toggle(p.id,task.id,false)
 ws.activeEditor={file:p.file,editor:{getValue:()=>p.file.raw.replace('初名','草稿改名')}}
 const current=await calendar.read(now.date),prior=await calendar.read(old.date)
 assert.equal(prior.tasks[0].text,'初名');assert(prior.tasks[0].done)
 assert.equal(current.tasks[0].text,'草稿改名');assert(!current.tasks[0].done)
 assert.equal(old.file.raw,oldRaw);assert(!p.file.raw.includes('草稿改名'))
})
test('读取中删除、同路径重新创建，晚到的旧结果不得覆盖新版本',async t=>{
 const {tasks,calendar,vault}=await fixture(t)
 const d=await tasks.day()
 let resume
 vault.read=()=>new Promise(r=>resume=r)
 const read=calendar.read(d.date)
 tasks.dailyFiles.set(d.date,{...d.file})
 resume(d.file.raw);assert.equal(await read,null)
})
const period={exports:{}}
new Function('module','require',fs.readFileSync(require.resolve('../../src/uiPeriod'),'utf8'))(period,k=>k==='obsidian'?{Component:class{},Notice:class{},setIcon(){},MarkdownRenderer:{render:async()=>{}}}:require(k))
function periodView(plugin){
 const wrap=new El()
 return {wrap,contentEl:new El(),title:()=>new El(),p:plugin,route:{page:'period',id:'2024-01-01:2024-12-31'},md:{addChild:x=>x,removeChild(){}}}
}
test('区间分页首屏仅读七日，旧读取晚于重新加载时不能覆盖当前页面',async t=>{
 const {plugin}=await fixture(t)
 const dates=Array.from({length:15},(_,i)=>'2024-01-'+String(30-i).padStart(2,'0'))
 const pending=[],read=[]
 plugin.calendarData={dates:()=>dates,read:d=>{read.push(d);return new Promise(resolve=>pending.push(resolve))}}
 const v=periodView(plugin)
 period.exports.render(v)
 assert.deepEqual(read,dates.slice(0,7))
 const list=v.wrap.children[1]
 plugin.calendarData.dates=()=>[]
 await v.reloadPeriod()
 const fresh=list.children[0]
 pending.forEach(resolve=>resolve(null))
 await new Promise(r=>setImmediate(r))
 assert.equal(list.children.length,1)
 assert.equal(list.children[0],fresh)
})
test('空白日期只在明确点击新建后调用 today，传回原日期与区间',async t=>{
 const {plugin,calls}=await fixture(t)
 plugin.today=(date,origin)=>calls.push([date,origin])
 const v=periodView(plugin)
 v.route={page:'blank',id:'2024-03-02',origin:'2024-03-01:2024-03-10'}
 period.exports.render(v)
 assert.equal(calls.length,0)
 await v.wrap.children[0].children[1].onclick()
 assert.deepEqual(calls,[[v.route.id,v.route.origin]])
})
const main={exports:{}}
new Function('module','require',fs.readFileSync(require.resolve('../../src/main'),'utf8'))(main,k=>k==='obsidian'?{Plugin:class{},SuggestModal:class{},Modal}:k.startsWith('./')?{}:require(k))
for(const slow of ['period','calendarDay']){
 test('跨页面竞态 · '+slow+' 原生保存延迟不得抢回用户已切换的页面',async()=>{
  const p=new main.exports(),calls=[]
  let resume
  p.ws={getActiveViewOfType:()=>({save:()=>new Promise(r=>resume=r)})}
  p.calendarData={dates:()=>[]}
  p.tasks={today:()=>'2024-02-29'}
  p.go=async page=>{p.nextRequest();calls.push(page)}
  const first=p[slow]('2024-02-15','2024-02-19')
  await p.go('projects')
  resume();await first
  assert.deepEqual(calls,['projects'])
 })
}
