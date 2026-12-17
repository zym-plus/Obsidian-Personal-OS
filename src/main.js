'use strict'
const {Plugin, Notice, MarkdownView, SuggestModal, Modal, setIcon}=require('obsidian')
const fs=require('fs').promises,path=require('path')
const {execFile}=require('child_process'),{promisify}=require('util')
const Assets=require('./assets'),Tasks=require('./tasks')
const {Side,Board,guard,pick,dialog}=require('./ui')
const {applyBatch}=require('./actions')

class Search extends SuggestModal{
  constructor(p){super(p.app);this.p=p;this.setPlaceholder('查找项目、专题、文件或搜索正文…');this.limit=60;require('./actionsForms').stylePicker(this,'搜索')}
  getSuggestions(q){
    const p=this.p,k=q.trim().toLowerCase(),a=[]
    const bodySearch={label:'搜索 Markdown 正文　“'+q+'”',open:()=>p.app.internalPlugins.getPluginById('global-search').instance.openGlobalSearch(q)}
    for(const r of p.tasks.projects.values())if(r.name.toLowerCase().includes(k))a.push({label:'项目　'+r.name,open:()=>p.openProject(r.id)})
    a.push(...p.store.search(k))
    for(const f of p.app.vault.getMarkdownFiles()){
      if(a.length>=60)break
      if(!/^(全部资产|项目管理)\//.test(f.path)&&f.basename.toLowerCase().includes(k))a.push({label:f.path,open:()=>p.app.workspace.getLeaf(false).openFile(f)})
    }
    if(k)a.splice(Math.min(5,a.length),0,bodySearch)
    return a
  }
  renderSuggestion(a,el){
    el.addClass('pos-choice')
    const icon=a.label.startsWith('专题')?'folder':a.label.startsWith('项目')?'layers':a.label.startsWith('搜索')?'search':'file-text'
    setIcon(el.createSpan('pos-choice-icon'),icon)
    el.createDiv({cls:'pos-choice-label',text:a.label})
    if(a.locate){
      const b=el.createSpan({cls:'clickable-icon',attr:{'aria-label':'在 Finder 中显示'}})
      b.style.float='right';setIcon(b,'folder-search')
      b.onclick=e=>{e.stopPropagation();this.close();a.locate()}
    }}
  onChooseSuggestion(a){guard(()=>a.open())()}
}
module.exports=class PersonalOS extends Plugin {
 async onload(){
   this.base=this.app.vault.adapter.getBasePath()
   this.drafts=new Map()
   this.store=new Assets(this);this.tasks=new Tasks(this)
   this.ws=this.app.workspace
   this.calendarData=new (require('./taskCalendar'))(this)
   require('./actionsProvider').install(this)
   require('./actionsOrganize').install(this)
   require('./uiEditor').install(this)
   this.registerView('pos-side',l=>new Side(l,this))
   this.registerView('pos-board',l=>new Board(l,this))
   for(const [id,name,fn] of [
     ['graph','知识图谱',()=>this.go('graph')],['calendar','日历',()=>this.openCalendar()],['today','今日',()=>this.today()],['projects','项目',()=>this.go('projects')],
     ['assets','全部资产',()=>this.assets()],['search','搜索',()=>this.search()],
     ['loose','无关联笔记',()=>this.store.newNote()],['project','新建项目',()=>this.projectDialog()],
     ['snapshot','创建本地快照',async()=>{const x=await this.snapshot();new Notice('已保存快照 '+x.id)}],
     ['batch','执行 AI 操作请求',()=>applyBatch(this)]
   ])this.addCommand({id,name,callback:guard(async()=>{if(!this.ready)throw Error('正在初始化，请稍后再试');return fn()})})
   this.registerEvent(this.ws.on('active-leaf-change',()=>{this.highlight();this.returnButton()}))
   this.registerEvent(this.ws.on('file-open',()=>this.returnButton()))
   this.register(()=>{this.closed=true;clearTimeout(this.auto);clearTimeout(this.refreshTimer);document.querySelectorAll('.pos-return').forEach(x=>x.remove())})
   this.ws.onLayoutReady(guard(async()=>{
      for(const name of ['系统','项目管理','每日记录','全部资产'])if(!this.app.vault.getAbstractFileByPath(name))await this.app.vault.createFolder(name)
      await this.store.init()
      await this.tasks.init()
      const d=await this.tasks.day()
      if(this.closed)return
      this.ready=true
      let side=this.ws.getLeavesOfType('pos-side')[0]
      if(!side){side=this.ws.getLeftLeaf(false);await side.setViewState({type:'pos-side'})}
      await this.ws.revealLeaf(side)
      side.view.render?.()
      for(const l of this.boards())l.view.render?.()
      const existing=this.ws.getMostRecentLeaf()?.view
      if(existing?.file?.path===d.file.path){this.returnButton();this.highlight()}
      else await this.go('today',d.date)
      this.auto=setTimeout(guard(()=>this.dailyBackup()),5000)
   }))
 }
 async dailyBackup(){
    if(this.closed)return
    this.auto=setTimeout(guard(()=>this.dailyBackup()),86400000)
    if(await this.existsBackup())await this.snapshot('daily')
 }
 backupPath(){return path.join(this.base,'..','开发源码','backup.py')}
 async existsBackup(){try{await fs.access(this.backupPath());return true}catch{return false}}
 async snapshot(mode='snapshot'){
   if(path.basename(this.base)!=='Obsidian Vault')throw Error('请检查备份根目录，当前库名与配置不符')
   if(!await this.existsBackup())throw Error('找不到相邻的 开发源码/backup.py，未创建快照')
   const r=await promisify(execFile)('/usr/bin/python3',[this.backupPath(),mode])
   return JSON.parse(r.stdout)
 }
 async log(event,details){
    await fs.appendFile(path.join(this.base,'系统/操作.jsonl'),JSON.stringify({time:new Date().toISOString(),event,details})+'\n',{mode:0o600})
 }
 boards(){return this.ws.getLeavesOfType('pos-board')}
 sides(){return this.ws.getLeavesOfType('pos-side')}
 highlight(){if(this.ready)for(const l of this.sides())l.view.highlight?.()}
 current(){
    const v=this.ws.getMostRecentLeaf()?.view
    if(v?.route)return v.route
    const f=v?.file?.path||''
    return {page:f.startsWith('项目管理/')?'project':f.startsWith('全部资产/')?'assets':'today'}
 }
 async go(page,id,origin){
    this.nextRequest()
    const w=this.ws,leaf=w.getMostRecentLeaf()||w.getLeaf(false)
    leaf.view.persistDraft?.()
    await leaf.setViewState({type:'pos-board',active:true,state:{page,id,origin}},{history:true})
    await w.revealLeaf(leaf)
    this.highlight()
 }
 async today(date,origin){
    const token=this.nextRequest()
    const d=await this.tasks.day(date)
    if(token===this.requestId)return this.go('today',d.date,origin)
 }
 nextRequest(){return this.requestId=(this.requestId||0)+1}
 openCalendar(anchor){
    const r=this.current(),f=this.ws.getActiveFile()
    const date=anchor||(['today','blank'].includes(r.page)&&r.id)||(f?.path.startsWith('每日记录/')&&f.basename)||this.tasks.today()
    this.calendarModal=new (require('./uiCalendar'))(this,date)
    this.calendarModal.open()
 }
 async calendarDay(date,origin){
    const token=this.nextRequest()
    await this.ws.getActiveViewOfType(MarkdownView)?.save()
    if(token!==this.requestId||this.closed)return
    if(date!==this.tasks.today()&&!this.calendarData.dates(date,date).length)return this.go('blank',date,origin)
    return this.today(date,origin)
 }
 async period(start,end){
    const token=this.nextRequest()
    await this.ws.getActiveViewOfType(MarkdownView)?.save()
    if(token!==this.requestId||this.closed)return
    return this.go('period',start+':'+end)
 }
 calendarChanged(date){
    if(!this.ready||this.closed)return
    const modal=this.calendarModal
    if(modal?.modalEl?.isConnected){
       modal.records=new Set(this.calendarData.dates())
       modal.render()
    }
    for(const leaf of this.boards()){
       const v=leaf.view
       if(v.route?.page==='period'){
          const [from,to]=v.route.id.split(':')
          if(date>=from&&date<=to)v.reloadPeriod?.()
       }else if(v.route?.page==='blank'&&v.route.id===date&&this.calendarData.dates(date,date).length){
          leaf.setViewState({type:'pos-board',state:{...v.route,page:'today'}})
       }
    }
 }
 openProject(id){return this.go('project',id)}
 assets(id='all'){return this.go('assets',id)}
 search(){new Search(this).open()}
 refreshAssets(){
   if(!this.ready)return
   clearTimeout(this.refreshTimer)
   this.refreshTimer=setTimeout(()=>{
     for(const l of this.sides())l.view.tree?.()
     for(const l of this.boards())l.view.list?.()
     if(this.ws.getActiveFile()?.path.startsWith('全部资产/'))this.returnButton()
   },60)
 }
 refreshTasks(id){
   if(!this.ready)return
   if(id)this.calendarData.notify(id.startsWith('p-')?this.tasks.today():id)
   for(const l of this.boards())l.view.update?.(id)
 }
 projectDialog(r){
    return dialog(this.app,r?'编辑项目':'新建项目',[
      ['项目名称',r?.name||''],['目标',r?.goal||''],
      ...(r?[['状态',r.status,['进行中','暂停','已完成','归档']]]:[])
    ],async([name,goal,status])=>{
      const result=r?await this.tasks.update(r.id,{name,goal,status}):await this.tasks.create(name,goal)
      await this.openProject(result.id)
    })
 }
 history(){
   pick(this.app,'打开每日记录',this.calendarData.dates().map(d=>({label:d,fn:()=>this.calendarDay(d)})))
 }
 link(d){
    const a=[]
    for(const r of this.tasks.projects.values())if(!['已完成','归档'].includes(r.status))for(const t of r.tasks)if(!t.parent&&!d.tasks.some(x=>x.id===t.id))
     a.push({label:r.name+'　·　'+t.text,fn:()=>this.tasks.link(d.date,r.id,t.id)})
    if(!a.length)return new Notice('没有可引用的任务，请先在项目中添加任务')
    pick(this.app,'引用项目任务',a)
 }
 async edit(r,title){
    const l=this.ws.getMostRecentLeaf()||this.ws.getLeaf(false)
    await l.openFile(r.file,{active:true,state:{mode:'source'}})
    const e=l.view.editor
    if(!e)return
    const lines=e.getValue().split('\n')
    const {start,end}=this.tasks.sectionRange(lines,title)
    if(start<0){new Notice('未找到「'+title+'」标题，请在原文中检查二级标题');this.returnButton();return}
    let i=end-1
    if(i<start){
       const heading=start-1
       e.replaceRange('\n',{line:heading,ch:lines[heading].length})
       i=start
    }
    while(i>start&&!lines[i]?.trim())i--
    const value=e.getLine(i)
    const tail=value.match(/\s+(?:<!--\s*ref:p-[\w-]+\s*-->\s+)?\^t-[\w-]+\s*$/)
    const pos={line:i,ch:tail?tail.index:value.length}
    e.setCursor(pos);e.scrollIntoView({from:pos,to:pos},true);e.focus()
    this.returnButton()
 }
 returnButton(){
    const view=this.ws.getActiveViewOfType(MarkdownView)
    if(!view)return
    view.containerEl.querySelectorAll('.pos-return').forEach(b=>b.remove())
    const f=view.file
    if(!f)return
    const pr=Array.from(this.tasks.projects.values()).find(p=>p.file===f)
    if(f.path.startsWith('全部资产/')){
       const asset=this.store.db.paths.get(f.path.normalize('NFC').toLowerCase())
       if(!asset)return
       const label=asset.folders.length?'所在位置':'关联到…'
       const button=view.addAction(asset.folders.length?'network':'link',label,guard(async()=>{
          await view.save()
          const a=this.store.db.asset(asset.id)
          return a.folders.length?this.store.locations(a):this.store.attach(a)
       }))
       button.addClass('pos-return');button.createSpan({text:label})
       return
    }
    if(!pr&&!f.path.startsWith('每日记录/')&&f.path!=='长期规划.md')return
    if(f.path.startsWith('每日记录/')){
       const cal=view.addAction('calendar-days','日历',()=>this.openCalendar(f.basename))
       cal.addClass('pos-return','pos-native-cal')
       cal.createSpan({text:'日历'})
    }
    const b=view.addAction(pr?'layers':'layout-dashboard',pr?'打开项目详情':'返回工作台',guard(async()=>{
       if(view.file!==f)return
       await view.save()
       if(pr){
         await this.tasks.refreshProject(pr.id)
         return this.openProject(pr.id)
       }
       return this.today(f.path.startsWith('每日记录/')?f.basename:undefined)
    }))
    if(pr)b.addClass('pos-return-project')
    b.createSpan({text:pr?'项目详情':f.path==='长期规划.md'?'今日':'返回工作台'})
    b.addClass('pos-return')
 }
}
