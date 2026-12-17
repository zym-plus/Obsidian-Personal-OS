'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const Tasks=require('../../src/tasks')
const CalendarData=require('../../src/taskCalendar')
const template=(date,work='记录',done=' ')=>
  '# '+date+'\n\n## 今日任务\n- ['+done+'] 自由项\n- [ ] 昔日标题 <!-- ref:p-plan --> ^t-ref\n\n## 工作记录\n'+work+'\n\n## 复盘\n旧日复盘\n'
const plan='---\nid: p-plan\nstatus: 进行中\n---\n## 任务清单\n- [x] 正式标题 ^t-ref\n## 项目记录\n'
const settle=()=>new Promise(resolve=>setTimeout(resolve,240))
async function sandbox(t){
  const fs=new Map(),reads=[],events=[],dispose=[],leaves=[]
  const vault=new EventEmitter(),workspace=new EventEmitter()
  const put=(path,raw)=>{
    const f={path,basename:path.split('/').at(-1).slice(0,-3),extension:'md',parent:{}}
    fs.set(f,raw)
    return f
  }
  const date='2026-12-15',older='2026-12-14'
  const old=put('每日记录/2026/'+older+'.md',template(older,'~~~md\n## 复盘\n~~~\n实际进度'))
  const current=put('每日记录/2026/'+date+'.md',template(date))
  const project=put('项目管理/计划.md',plan)
  put('每日记录/2026/2026-02-30.md','日期无效')
  put('全部资产/2025-03-21.md','同名资产')
  vault.read=async f=>{reads.push(f);if(!fs.has(f))throw Object.assign(Error('missing'),{code:'ENOENT'});return fs.get(f)}
  vault.getAbstractFileByPath=name=>({children:[...fs.keys()].filter(f=>f.path.startsWith(name+'/'))})
  vault.create=vault.process=vault.modify=vault.createFolder=()=>{throw Error('只读投影试图修改仓库')}
  workspace.getLeavesOfType=()=>leaves
  const plugin={app:{vault,workspace},store:{async ensureProject(){}},registerEvent(){},register:fn=>dispose.push(fn),
    calendarChanged:date=>events.push(date),refreshTasks(){},log:()=>{throw Error('只读投影不应记操作日志')}}
  const tasks=plugin.tasks=new Tasks(plugin)
  tasks.today=()=>date
  await tasks.init()
  const calendar=new CalendarData(plugin)
  reads.length=0
  t.after(()=>dispose.forEach(fn=>fn()))
  return {vault,workspace,fs,put,tasks,calendar,events,reads,leaves,current,old,project,date,older,dispose}
}
test('日期范围只索引存在的记录，缺失日期零读取，历史不写 ID、不加入任务缓存',async t=>{
  const {calendar,older,date,tasks,reads,fs,old}=await sandbox(t)
  const initial=fs.get(old)
  assert.deepEqual(calendar.dates(),[date,older])
  assert.deepEqual(calendar.dates(older,older),[older])
  assert.deepEqual(calendar.dates('2025-01-01','2025-12-31'),[])
  assert.equal(await calendar.read('2026-01-01'),null)
  assert.equal(await calendar.read('2026-02-30'),null)
  assert.deepEqual(reads,[])
  const record=await calendar.read(older)
  assert.equal(record.file,old)
  assert.equal(record.tasks[1].done,false)
  assert.equal(record.tasks[1].text,'昔日标题')
  assert.equal(record.review,'旧日复盘')
  assert.match(record.work,/实际进度$/)
  assert.deepEqual(reads,[old])
  assert.equal(tasks.days.size,0)
  assert.equal(fs.get(old),initial)
})
test('今日未打开时按项目原任务解析，磁盘变动在任务缓存刷新之前可见',async t=>{
  const {calendar,fs,project,date,tasks}=await sandbox(t)
  const r=await calendar.read(date)
  assert.equal(r.tasks[1].done,true)
  assert.equal(r.tasks[1].text,'正式标题')
  fs.set(project,plan.replace('[x] 正式标题','[ ] 修改标题'))
  assert.equal((await calendar.read(date)).tasks[1].text,'修改标题')
  assert.equal((await calendar.read(date)).tasks[1].done,false)
  assert.equal(tasks.projects.get('p-plan').tasks[0].text,'正式标题')
  fs.set(project,plan.replace('^t-ref','^t-ref\n    - [ ] 子任务 ^t-child'))
  assert.equal((await calendar.read(date)).tasks[1].refParent,true)
  fs.delete(project)
  assert.equal((await calendar.read(date)).tasks[1].missing,true)
  assert.equal(tasks.days.size,0)
})
test('当前原生编辑器优先于另一份草稿和磁盘，空草稿不回退到旧内容，阅读模式不覆盖正文',async t=>{
  const {workspace,calendar,old,current,project,date,older,leaves,reads}=await sandbox(t)
  workspace.activeEditor={file:old,editor:{getValue:()=>template(older,'尚未保存','x')}}
  leaves.push({view:{file:old,editor:{getValue:()=>template(older,'另一份')}}})
  const r=await calendar.read(older)
  assert.equal(r.work,'尚未保存')
  assert(r.tasks[0].done)
  workspace.activeEditor.editor.getValue=()=>''
  assert.equal((await calendar.read(older)).review,'')
  assert.deepEqual(reads,[])
  workspace.activeEditor={file:project,editor:{getValue:()=>plan.replace('正式标题','项目草稿')}}
  leaves.push({view:{file:current,getMode:()=>'preview',editor:{getValue:()=>''}}})
  assert.equal((await calendar.read(date)).tasks[1].text,'项目草稿')
})
test('未打开的旧日新增、修改、改名、移出目录和删除按日期去抖，卸载清理待发通知',async t=>{
  const {workspace,vault,calendar,events,fs,put,dispose}=await sandbox(t)
  const a='2024-02-29',b='2024-03-01'
  const f=put('每日记录/2024/'+a+'.md',template(a))
  vault.emit('create',f);vault.emit('modify',f);workspace.emit('editor-change',{}, {file:f})
  await settle()
  assert.deepEqual(events.splice(0),[a])
  const path=f.path
  f.path='每日记录/'+b+'.md';f.basename=b;vault.emit('rename',f,path)
  await settle()
  assert.deepEqual(events.splice(0).sort(),[a,b])
  assert.equal(await calendar.read(a),null)
  assert.equal((await calendar.read(b)).file,f)
  const renamed=f.path;f.path='全部资产/'+b+'.md';vault.emit('rename',f,renamed)
  await settle()
  assert.deepEqual(events.splice(0),[b])
  assert.equal(await calendar.read(b),null)
  f.path=path;f.basename=a;vault.emit('create',f);fs.delete(f);vault.emit('delete',f)
  await settle()
  assert.deepEqual(events.splice(0),[a])
  assert.equal(await calendar.read(a),null)
  vault.emit('create',f);dispose.forEach(fn=>fn())
  await settle()
  assert.deepEqual(events,[])
})
test('跨午夜后只呈现当日文件中已经保存的勾选，不再联动未来项目状态',async t=>{
  const {calendar,date,tasks,reads,current}=await sandbox(t)
  assert.equal((await calendar.read(date)).tasks[1].done,true)
  reads.length=0
  tasks.today=()=>'2026-12-16'
  assert.equal((await calendar.read(date)).tasks[1].done,false)
  assert.deepEqual(reads,[current])
})
test('今日原生编辑器刚取消勾选，保存前先显示当前输入，不写入项目',async t=>{
  const {tasks,calendar,date,current,project,fs,workspace}=await sandbox(t)
  const saved=template(date).replace('[ ] 昔日标题','[x] 正式标题')
  fs.set(current,saved)
  tasks.days.set(date,Tasks.parseRecord(current,saved))
  workspace.activeEditor={file:current,editor:{getValue:()=>saved.replace('[x] 正式标题','[ ] 正式标题')}}
  assert.equal((await calendar.read(date)).tasks[1].done,false)
  assert.equal(fs.get(current),saved)
  assert.equal(fs.get(project),plan)
  assert.equal(tasks.projects.get('p-plan').tasks[0].done,true)
})
