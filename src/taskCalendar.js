'use strict'

const Tasks=require('./tasks')

function dateFromPath(path){
  const match=typeof path==='string'&&path.match(/^每日记录\/(?:[^/]+\/)*(\d{4}-\d{2}-\d{2})\.md$/)
  if(!match)return null
  const d=new Date(match[1])
  return !isNaN(d)&&d.toISOString().slice(0,10)===match[1]?match[1]:null
}

// This is a read model. It shares the existing file index and Markdown parser,
// never asks the task service to open a day or synchronise a project.
module.exports=class CalendarData{
  constructor(plugin){
    this.plugin=plugin
    this.vault=plugin.app.vault
    this.workspace=plugin.app.workspace
    this.tasks=plugin.tasks
    this.timers=new Map()
    const changed=file=>{
      const date=dateFromPath(file?.path)
      if(date)this.notify(date)
      else if(file?.path?.startsWith('项目管理/')&&file.extension==='md')this.notify(this.tasks.today())
    }
    const on=(target,name,fn)=>{
      if(target?.on)plugin.registerEvent(target.on(name,fn))
    }
    for(const name of ['create','modify','delete'])on(this.vault,name,changed)
    on(this.vault,'rename',(file,oldPath)=>{
      changed({path:oldPath,extension:oldPath?.split('.').pop()})
      changed(file)
    })
    on(this.workspace,'editor-change',(_editor,info)=>changed(info?.file))
    plugin.register(()=>{
      this.stopped=true
      for(const timer of this.timers.values())clearTimeout(timer)
      this.timers.clear()
    })
  }

  notify(date){
    if(this.stopped)return
    clearTimeout(this.timers.get(date))
    this.timers.set(date,setTimeout(()=>{
      this.timers.delete(date)
      if(!this.stopped)Promise.resolve().then(()=>this.plugin.calendarChanged(date)).catch(console.error)
    },180))
  }

  dates(start='',end='9999-12-31'){
    const result=[]
    for(const [date,f] of this.tasks.dailyFiles){
      if(date>=start&&date<=end&&dateFromPath(f.path)===date)result.push(date)
    }
    return result.sort().reverse()
  }

  // Retain unsaved text, including an intentionally empty buffer. A preview
  // pane's hidden editor can be stale and must not mask the disk record.
  buffer(file){
    const ws=this.workspace
    const get=view=>{
      if(view?.file?.path!==file.path||view.getMode?.()==='preview')return
      return view.editor?.getValue?.()
    }
    const active=get(ws?.activeEditor)
    if(typeof active==='string')return active
    for(const leaf of ws?.getLeavesOfType?.('markdown')||[]){
      if(leaf.isDeferred)continue
      const text=get(leaf.view)
      if(typeof text==='string')return text
    }
  }

  async read(date){
    const file=this.tasks.dailyFiles.get(date)
    if(!file||dateFromPath(file.path)!==date)return null
    const draft=this.buffer(file)
    let raw=draft
    if(raw===undefined){
      try{raw=await this.vault.read(file)}
      catch(err){
        if(err?.code==='ENOENT'||this.tasks.dailyFiles.get(date)!==file)return null
        throw err
      }
    }
    if(this.tasks.dailyFiles.get(date)!==file||dateFromPath(file.path)!==date)return null
    const day=Tasks.parseRecord(file,raw)
    if(day?.date!==date)return null
    const section=title=>{
      const {start,end}=this.tasks.sectionRange(day.lines,title)
      return start<0?'':day.lines.slice(start,end).join('\n').replace(/^\n+|\n+$/g,'')
    }
    if(date===this.tasks.today())await this.resolveToday(day)
    if(this.tasks.dailyFiles.get(date)!==file||dateFromPath(file.path)!==date)return null
    return {date,file,tasks:day.tasks,work:section('工作记录'),review:section('复盘')}
  }

  async resolveToday(day){
    const prior=this.tasks.days.get(day.date)
    const live=new Map()
    for(const t of day.tasks){
      if(!t.ref)continue
      const project=this.tasks.projects.get(t.ref)
      if(project&&!live.has(t.ref)){
        // A disk event may precede the task service's own debounce. Only the
        // source files actually linked from this day need to be consulted.
        let text=this.buffer(project.file)
        if(text===undefined){
          try{text=await this.vault.read(project.file)}
          catch(err){if(err?.code!=='ENOENT')throw err}
        }
        const record=typeof text==='string'?(text===project.raw?project:Tasks.parseRecord(project.file,text)):null
        live.set(t.ref,record?.id===t.ref?record:null)
      }
      const source=live.get(t.ref)?.tasks.find(x=>x.id===t.id)
      t.missing=!source
      t.refParent=!!source?.parent
      if(!source)continue
      const last=day.raw!==prior?.raw&&prior?.tasks.find(x=>x.id===t.id&&x.ref===t.ref)
      // Before Obsidian saves a fresh toggle in today's native editor, the
      // user's new mark takes precedence over the project's older checkbox.
      if(!last||last.done===t.done||source.parent)t.done=source.done
      t.text=source.text
    }
  }
}
