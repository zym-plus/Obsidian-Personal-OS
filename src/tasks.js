'use strict'

// Only Markdown is authoritative. The cache is rebuilt for projects at startup
// and for daily notes on demand. Each write checks the actual file before commit.
const {randomUUID} = require('crypto')
const uid = kind => kind + '-' + randomUUID().replace(/-/g,'')
const statuses = ['进行中','暂停','已完成','归档']
const isDate = s => /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s
const dailyFile = f => f?.extension==='md' && f.path.startsWith('每日记录/') && isDate(f.basename)
const projectFile = f => f?.extension==='md' && f.path.startsWith('项目管理/')
function check(test,msg){if(!test) throw new Error(msg)}
function oneLine(value,emptyOK=false) {
  const s=String(value??'').trim()
  check((emptyOK||s)&&!/[\r\n\0]/.test(s),'请输入单行内容')
  return s
}
function taskText(raw){
  const s=oneLine(raw)
  check(!/<!--\s*ref:/i.test(s),'请使用引用项目任务功能，不能手动输入引用标记')
  checkSection(section(['## 任务清单','- [ ] '+s],'任务清单'))
  return s
}
function cleanName(name){
  const s=oneLine(name).normalize('NFC')
  check(!/[\\/:*?"<>|#^[\]]/.test(s)&&!s.startsWith('.')&&s.length<100,'项目名含特殊字符或过长')
  return s
}
function scalar(s){
  if(!s)return ''
  if(s[0]==='"'){try{return JSON.parse(s)}catch{}}
  return s.replace(/^'(.*)'$/,"$1").replace(/''/g,"'")
}
function fields(lines) {
  const data={}
  if(lines[0]!=='---')return data
  for(let i=1;i<lines.length&&lines[i]!=='---';i++) {
    const m=lines[i].match(/^(id|goal|status):\s*(.*)$/)
    if(m)data[m[1]]=scalar(m[2].trim())
  }
  return data
}
// Read headings and tasks only in visible Markdown. A dangling block is not
// a safe insertion boundary, even when the file has a visible title.
function section(lines,title) {
  let fence='',comment='',start=-1
  const live=new Set()
  let first=0
  if(lines[0]==='---'){
    const close=lines.indexOf('---',1)
    if(close<0)return {start,end:lines.length,live,unfinished:true}
    first=close+1
  }
  for(let i=first;i<lines.length;i++){
    const s=lines[i]
    if(fence){
      if(s.trim().startsWith(fence)&&s.trim().split('').every(c=>c===fence[0]))fence=''
      continue
    }
    const code=!comment&&s.match(/^\s*(`{3,}|~{3,})/)
    if(code){fence=code[1];continue}
    const hidden=!!comment
    // Ignore delimiters inside inline code and consume closing markers once.
    for(const m of s.matchAll(/\\.|\x60+|<!--|-->|%%/g)){
      const marker=m[0]
      if(comment){
        if(marker===comment)comment=''
      }else if(marker==='<!--')comment='-->'
      else if(marker==='%%')comment='%%'
      else if(marker.startsWith('`'))comment=marker
    }
    if(comment.startsWith('`'))comment=''
    if(hidden)continue
    if(/^#{1,2}\s+/.test(s)){
      if(start>=0)return {start,end:i,live,unfinished:false}
      if(s.trim()==='## '+title)start=i+1
    }else if(start>=0)live.add(i)
  }
  return {start,end:lines.length,live,unfinished:!!(fence||comment)}
}
function checkSection(range) {
  check(!range.unfinished,'代码块或注释未闭合，请先在原生编辑器中补全')
}
function parse(file,raw) {
  const lines=raw.split(/\r?\n/),daily=dailyFile(file),meta=fields(lines)
  if(!daily&&!/^p-[a-zA-Z0-9-]+$/.test(meta.id||''))return null
  const r = daily? {date:file.basename} : {id:meta.id,name:file.basename,goal:String(meta.goal??''),status:statuses.includes(meta.status)?meta.status:'进行中'}
  const range=section(lines,daily?'今日任务':'任务清单')
  const tasks=[],seen=new Set(),stack=[]
  for(const i of range.live){
    const m=lines[i].match(/^(\s*[-*+]\s+)\[([ xX])\]\s+(.*?)\s*$/)
    if(!m)continue
    let text=m[3]
    const block=text.match(/(?:^|\s+)\^([A-Za-z0-9-]+)$/)
    if(block)text=text.slice(0,block.index).trim()
    const ref=daily&&text.match(/\s*<!--\s*ref:(p-[a-zA-Z0-9-]+)\s*-->$/)
    if(ref)text=text.slice(0,ref.index).trim()
    if(!text)continue
    const fresh=!block||seen.has(block[1])
    const id=fresh?uid('t'):block[1]
    seen.add(id)
    const indent=m[1].match(/^\s*/)[0].replace(/\t/g,'    ').length
    const task={id,text,done:m[2]!==' ',indent,parent:false,line:i,prefix:m[1],fresh}
    if(ref&&block&&!fresh)task.ref=ref[1]
    while(stack.length&&stack.at(-1).indent>=indent)stack.pop()
    if(stack.length)stack.at(-1).parent=true
    stack.push(task)
    tasks.push(task)
  }
  return Object.assign(r,{tasks,file,raw,lines,range,eol:raw.includes('\r\n')?'\r\n':'\n'})
}
function row(t) {
  return (t.prefix||'- ')+'['+(t.done?'x':' ')+'] '+t.text+(t.ref?' <!-- ref:'+t.ref+' -->':'')+' ^'+t.id
}
function lookup(r,id){
  const task=r.tasks.find(t=>t.id===id)
  check(task,'未找到任务，请重新打开页面')
  return task
}
function appendTask(r,task){
  check(r.range.start>=0,'未找到任务清单标题，请先恢复原始标题')
  checkSection(r.range)
  let i=r.range.end
  while(i>r.range.start&&!r.lines[i-1].trim())i--
  r.lines.splice(i,0,row(task))
}
function keyOf(r){return r.id||r.date}

class Tasks {
  // Read-only projections must not call day() or _load(), which can persist changes.
  static parseRecord(file,raw){return parse(file,raw)}
  constructor(plugin) {
    this.plugin=plugin
    this.vault=plugin.app.vault
    this.projects=new Map()
    this.projectKeys=new WeakMap()
    this.days=new Map()
    this.dailyFiles=new Map()
    this.queue=Promise.resolve()
    this.timers=new Map()
  }
  sectionRange(lines,title){
    const range=section(lines,title)
    return {start:range.start,end:range.end}
  }
  today(){
    const d=new Date()
    return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-')
  }
  dates(){return Array.from(this.dailyFiles.keys()).sort().reverse()}
  _run(fn){
    const p=this.queue.then(fn)
    this.queue=p.catch(()=>{})
    return p
  }
  _get(key){return this.projects.get(key)||this.days.get(key)}
  _event(type,details){
    return Promise.resolve(this.plugin.log(type,details)).catch(e=>this._warn(e))
  }
  _warn(e){
    console.error('Personal OS',e)
    try{new (require('obsidian').Notice)('Personal OS · '+e.message)}catch{}
  }
  async init(){
    const walk=async f=>{
      if(f?.children)for(const child of [...f.children])await walk(child)
      else if(dailyFile(f))this.dailyFiles.set(f.basename,f)
      else if(projectFile(f))try{await this._load(f,false)}catch(e){this._warn(e)}
    }
    for(const dir of ['每日记录','项目管理'])await walk(this.vault.getAbstractFileByPath(dir))
    const watch=(file)=>{
      if(this.stopped||(!projectFile(file)&&!dailyFile(file)))return
      if(dailyFile(file))this.dailyFiles.set(file.basename,file)
      clearTimeout(this.timers.get(file))
      this.timers.set(file,setTimeout(()=>{
        this.timers.delete(file)
        this._run(async()=>{
          if(!file.parent||this.stopped)return
          if(dailyFile(file)&&!this.days.has(file.basename))return
          const prev=dailyFile(file)?this.days.get(file.basename):Array.from(this.projects.values()).find(p=>p.file===file)
          const raw=await this.vault.read(file)
          if(prev?.raw===raw&&(!prev.id||prev.name===file.basename))return
          const next=await this._load(file,true,raw)
          if(next?.id)await this._sync()
        }).catch(e=>this._warn(e))
      },300))
    }
    const forget=(file)=>{
      clearTimeout(this.timers.get(file))
      this.timers.delete(file)
      for(const [id,r] of this.projects)if(r.file===file){this.projects.delete(id);this.projectKeys.delete(file);this.plugin.refreshTasks(id);this._run(()=>this._sync(id)).catch(e=>this._warn(e))}
      for(const [date,f] of this.dailyFiles)if(file===f){this.dailyFiles.delete(date);this.days.delete(date);this.plugin.refreshTasks(date)}
    }
    for(const [type,fn] of Object.entries({
      create:watch,modify:watch,delete:forget,
      rename:f=>{if(!projectFile(f))forget(f);watch(f)}
    }))this.plugin.registerEvent(this.vault.on(type,fn))
    this.plugin.register?.(()=>{this.stopped=true;for(const timer of this.timers.values())clearTimeout(timer)})
  }
  async _commit(r,lines=r.lines){
    const text=lines.join(r.eol)
    if(text===r.raw)return !r.id||r.file.basename===r.name?r:parse(r.file,text)
    await this.vault.process(r.file,raw=>{
      check(raw===r.raw,'文件已被其他窗口修改，请重试')
      return text
    })
    return parse(r.file,text)
  }
  async _cache(r,notify=true){
    const key=keyOf(r),prev=this._get(key)
    if(r.id){
      check(!prev||prev.file===r.file,'项目 ID 冲突，未覆盖已有项目')
      if(prev?.name!==r.name)await this.plugin.store.ensureProject(r.id,r.name)
      this.projects.set(key,r)
      this.projectKeys.set(r.file,key)
      if(prev){
        const before=new Set(prev.tasks.filter(t=>!t.parent).map(t=>t.id))
        const after=new Set(r.tasks.filter(t=>!t.parent).map(t=>t.id))
        const added=[...after].filter(t=>!before.has(t)),removed=[...before].filter(t=>!after.has(t))
        if(added.length||removed.length)await this._event('project.scope',{id:key,added,removed})
      }
    }else{
      // Recompute after every commit, including reparses that assign new IDs.
      if(r.date===this.today())for(const t of r.tasks)if(t.ref){
        const current=this.projects.get(t.ref)?.tasks.find(x=>x.id===t.id)
        t.missing=!current
        t.refParent=!!current?.parent
      }
      this.days.set(key,r)
      this.dailyFiles.set(key,r.file)
    }
    if(notify&&(prev?.raw!==r.raw||prev?.name!==r.name||r.tasks.some((t,i)=>t.missing!==prev?.tasks[i]?.missing||t.refParent!==prev?.tasks[i]?.refParent)))this.plugin.refreshTasks(key)
    return r
  }
  async _load(file,notify=true,raw=null){
    let r=parse(file,raw??await this.vault.read(file))
    const oldId=this.projectKeys.get(file)
    if(oldId&&oldId!==r?.id){
      this.projects.delete(oldId)
      this.projectKeys.delete(file)
      if(notify)this.plugin.refreshTasks(oldId)
      if(!r)throw new Error('项目元数据缺失，已停止自动同步 '+file.path)
    }
    if(!r)return null
    const prev=this._get(keyOf(r))
    if(r.id&&prev&&prev.file!==file)throw new Error('项目 ID 冲突，请检查 '+file.path)
    if(r.date&&r.date!==this.today()){
      // No background writes to prior days. Non-managed historical tasks get
      // an in-memory id until that note is deliberately edited.
      return this._cache(r,notify)
    }
    for(const t of r.tasks){
      if(t.fresh)r.lines[t.line]=row(t)
      if(!t.ref)continue
      let source=this.projects.get(t.ref)
      if(!source?.tasks.some(x=>x.id===t.id)){
        const matches=[...this.projects.values()].filter(p=>p.tasks.some(x=>x.id===t.id))
        if(matches.length!==1){t.missing=true;continue}
        source=matches[0]
        t.ref=source.id
      }
      const earlier=prev?.tasks.find(x=>x.id===t.id&&x.ref===t.ref)
      if(earlier&&earlier.done!==t.done&&!lookup(source,t.id).parent){
        // Native checkbox change in today's note, not a project refresh.
        await this._mutate(t.ref,'task.toggle',s=>{
          const target=lookup(s,t.id)
          if(target.parent)return
          s.lines[target.line]=row({...target,done:t.done})
        },false,{task:t.id,done:t.done})
        source=this.projects.get(t.ref)
      }
      const original=lookup(source,t.id)
      r.lines[t.line]=row({...t,text:original.text,done:original.done})
    }
    r=await this._commit(r)
    return this._cache(r,notify)
  }
  async _sync(id){
    const d=this.days.get(this.today())
    if(d?.tasks.some(t=>t.ref&&(!id||t.ref===id||t.missing)))await this._load(d.file)
  }
  day(date=this.today()){
    return this._run(async()=>{
      check(isDate(date),'无效日期')
      const dir='每日记录/'+date.slice(0,4),path=dir+'/'+date+'.md'
      let f=this.dailyFiles.get(date)||this.vault.getAbstractFileByPath(path)
      if(!f){
        if(!this.vault.getAbstractFileByPath(dir))await this.vault.createFolder(dir)
        f=await this.vault.create(path,'# '+date+'\n\n## 今日任务\n\n## 工作记录\n\n## 复盘\n\n')
        await this._event('day.create',{path})
      }
      return this._load(f,false)
    })
  }
  create(name,goal=''){
    return this._run(async()=>{
      name=cleanName(name);goal=oneLine(goal,true)
      const path='项目管理/'+name+'.md',id=uid('p')
      check(!this.vault.getAbstractFileByPath(path),'同名项目已存在')
      const text=['---','id: '+id,'status: 进行中','goal: '+JSON.stringify(goal),'---','','# '+name,'','## 任务清单','','## 项目记录','',''].join('\n')
      const file=await this.vault.create(path,text)
      await this._event('project.create',{path,id})
      return this._load(file)
    })
  }
  async _fresh(key){
    let cached=this._get(key)
    check(cached,'未打开该记录')
    const raw=await this.vault.read(cached.file)
    if(raw!==cached.raw||(cached.id&&cached.file.basename!==cached.name))cached=await this._load(cached.file,true,raw)
    check(cached&&keyOf(cached)===key,'任务归属已变化，请重新打开记录')
    return cached
  }
  async refreshProject(id){
    return this._run(async()=>{
      const prev=this.projects.get(id)
      check(prev,'未找到项目，请重新打开项目列表')
      const current=await this._fresh(id)
      if(prev!==current)await this._sync(id)
      return current
    })
  }
  async _mutate(key,type,fn,sync=true,details={}){
    const prev=this._get(key),cached=await this._fresh(key)
    const temp={...cached,lines:[...cached.lines]}
    for(const t of temp.tasks)if(t.fresh)temp.lines[t.line]=row(t)
    try{fn(temp)}catch(e){
      // A rejected click may still have observed a native edit. Its debounced
      // file event will see the new cache and otherwise skip today's refresh.
      if(sync&&cached.id&&prev!==cached)await this._sync(cached.id)
      throw e
    }
    const result=await this._commit(temp)
    await this._event(type,{id:key,path:result.file.path,...details})
    await this._cache(result)
    if(result.id&&sync)await this._sync(result.id)
    return result
  }
  update(id,{name,goal,status}){
    return this._run(async()=>{
      const p=this.projects.get(id)
      check(p,'未找到项目')
      const end=p.lines.indexOf('---',1)
      check(end>0,'项目属性未闭合，请先在原生编辑器中修复')
      for(let i=1;i<end;i++)if(/^(goal|status):/.test(p.lines[i])){
        let j=i+1
        while(j<end&&!p.lines[j].trim())j++
        check(!/^(goal|status):\s*[|>]/.test(p.lines[i])&&!/^\s+\S/.test(p.lines[j]),'项目属性包含多行，请先在原生编辑器中调整为单行')
      }
      name=cleanName(name??p.name)
      goal=oneLine(goal??p.goal,true)
      status=status??p.status
      check(statuses.includes(status),'无效状态')
      const from=p.file.path,to='项目管理/'+name+'.md'
      check((await this.vault.read(p.file))===p.raw,'项目内容已变化，请重新打开记录')
      if(name!==p.name){
        check(!this.vault.getAbstractFileByPath(to),'同名项目已存在')
        await this.plugin.app.fileManager.renameFile(p.file,to)
      }
      return this._mutate(id,'project.update',r=>{
        for(const [field,value] of Object.entries({status,goal:JSON.stringify(goal)})){
          const end=r.lines.indexOf('---',1)
          check(end>0,'无效项目属性')
          const idx=r.lines.findIndex((s,i)=>i<end&&s.startsWith(field+':'))
          if(idx<0)r.lines.splice(end,0,field+': '+value)
          else r.lines[idx]=field+': '+value
        }
        const heading=r.lines.indexOf('# '+p.name)
        if(heading!==-1)r.lines[heading]='# '+name
      },true,{from,to,status})
    })
  }
  add(key,text){
    return this._run(()=>this._mutate(key,'task.add',r=>appendTask(r,{id:uid('t'),text:taskText(text)})))
  }
  link(date,projectId,taskId){
    return this._run(async()=>{
      check(date===this.today(),'仅今日可引用项目任务')
      const prior=this.projects.get(projectId)
      const p=await this._fresh(projectId)
      if(prior!==p)await this._sync(projectId)
      const t=lookup(p,taskId)
      check(!t.parent,'请选择可执行的子任务')
      return this._mutate(date,'task.link',r=>{
        check(!r.tasks.some(x=>x.id===taskId),'今天已引用该任务')
        appendTask(r,{id:taskId,text:t.text,done:t.done,ref:projectId})
      },false,{task:taskId,projectId})
    })
  }
  replaceRef(date,projectId,parentId,childId){
    return this._run(async()=>{
      check(date===this.today(),'仅可更换今日引用')
      const p=await this._fresh(projectId),parent=lookup(p,parentId),child=lookup(p,childId)
      const a=p.tasks.indexOf(parent),b=p.tasks.indexOf(child)
      check(parent.parent&&!child.parent&&b>a&&p.tasks.slice(a+1,b+1).every(x=>x.indent>parent.indent),'子任务已变更，请重新选择')
      return this._mutate(date,'task.replaceRef',r=>{
        const old=lookup(r,parentId)
        check(old.ref===projectId&&!old.parent,'今日任务结构已变化，请重新选择')
        check(!r.tasks.some(x=>x.id===childId),'该子任务已经引用')
        r.lines[old.line]=row({...old,id:childId,text:child.text,done:child.done})
      },false,{parentId,childId,projectId})
    })
  }
  _change(key,id,patch,type){
    return this._run(async()=>{
      check(this._get(key),'未打开该记录')
      // An editor may have linked or detached this row inside the debounce window.
      const t=lookup(await this._fresh(key),id)
      if(t.ref)check(key===this.today(),'历史引用已冻结')
      await this._mutate(t.ref||key,type,r=>{
        const target=lookup(r,id)
        check(!target.ref,'任务引用已变更，请重试')
        check(!target.parent||(!t.ref&&type!=='task.toggle'),'此任务已拆分，请选择可执行的子任务')
        r.lines[target.line]=row({...target,...patch})
      },true,{task:id,...('done' in patch?{done:patch.done}:{})})
      return this._get(key)
    })
  }
  toggle(key,id,done){return this._change(key,id,{done:!!done},'task.toggle')}
  edit(key,id,text){return this._change(key,id,{text:taskText(text)},'task.edit')}
  remove(key,id){
    return this._run(()=>this._mutate(key,'task.remove',r=>{
      const t=lookup(r,id)
      check(!t.ref||key===this.today(),'历史引用已冻结')
      check(!t.parent,'请先调整子任务')
      r.lines.splice(t.line,1)
    },true,{task:id}))
  }
  move(key,id,delta){
    return this._run(()=>this._mutate(key,'task.move',r=>{
      const t=lookup(r,id),a=r.tasks,index=a.indexOf(t)
      let first=index,second=index
      if(delta<0){do{first--}while(a[first]?.indent>t.indent)}
      else {do{second++}while(a[second]?.indent>t.indent)}
      if(a[first]?.indent!==t.indent||a[second]?.indent!==t.indent)return
      let last=second
      while(a[last+1]?.indent>t.indent)last++
      const l=a[first].line,m=a[second].line,h=a[last].line+1
      check(h-l===last-first+1,'任务之间有其他正文，请在原生编辑器中移动')
      r.lines.splice(l,h-l,...r.lines.slice(m,h),...r.lines.slice(l,m))
    },true,{task:id,delta}))
  }
  readSection(key,title){
    const r=this._get(key),s=section(r.lines,title)
    return s.start<0?'':r.lines.slice(s.start,s.end).join('\n').replace(/^\n+|\n+$/g,'')
  }
  writeSection(key,title,body,expected){
    return this._run(()=>this._mutate(key,'section.update',r=>{
      check((r.id?['项目记录']:['工作记录','复盘']).includes(title),'无效标题')
      const range=section(r.lines,title)
      check(range.start>=0,'找不到章节，请在原生编辑器补上标题')
      checkSection(range)
      check(expected===undefined||this.readSection(key,title)===expected,'正文已在其他窗口更新，请重新打开记录')
      const lines=body.replace(/\r\n/g,'\n').split('\n')
      check(!lines.some(s=>/^#{1,2}\s/.test(s)),'章节内请使用三级或更小的标题')
      checkSection(section(['## '+title,...lines],title))
      r.lines.splice(range.start,range.end-range.start,'',...lines,'')
    },true,{title}))
  }
}
module.exports=Tasks
