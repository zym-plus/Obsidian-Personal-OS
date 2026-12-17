'use strict'
const {Scope,ItemView, Modal, SuggestModal, Notice, Menu, MarkdownRenderer, Component, setIcon}=require('obsidian')
function guard(fn){return async(...args)=>{try{return await fn(...args)}catch(e){console.error('Personal OS',e);new Notice(e.message||String(e),7000)}}}
function div(el,cls,text){return el.createDiv({cls,text})}
function icon(el,key){const i=el.createSpan({cls:'pos-icon'});setIcon(i,key);return i}
function button(el,key,text,fn,cls=''){
 const b=el.createEl('button',{cls:'pos-b '+cls})
 if(key)icon(b,key)
 if(text)b.createSpan({text})
 b.onclick=guard(fn);return b
}
function tool(el,key,label,fn){
 const b=button(el,key,'',fn,'pos-tool');b.setAttribute('aria-label',label);return b
}
function pick(app,label,choices){
 return require('./actionsForms').pick(app,label,choices)
}
function dialog(app,title,fields,fn,action='保存'){
 return require('./actionsForms').dialog(app,title,fields,fn,action)
}
function stats(r){
 const items=r.tasks.filter(x=>!x.parent&&!x.refParent&&!x.missing),n=items.length,d=items.filter(x=>x.done).length
 return {d,n,pc:n?Math.round(100*d/n):0}
}
function progress(el,r,mode=''){
 const {d,n,pc}=stats(r),a=div(el,'pos-progress '+mode)
 if(!n){div(a,'pos-quiet','尚未制定计划');return}
 a.setAttribute('aria-label','已完成 '+d+' 项，共 '+n+' 项')
 div(a,'pos-num',d+' / '+n)
 const track=div(a,'pos-track');div(track,'pos-fill').style.width=pc+'%'
 div(a,'pos-rate',pc+'%')
}
class Side extends ItemView{
 constructor(l,p){super(l);this.p=p}
 getViewType(){return 'pos-side'}
 getDisplayText(){return 'Personal OS'}
 getIcon(){return 'panels-top-left'}
 async onOpen(){if(this.p.ready)this.render()}
 render(){
   const p=this.p,e=this.contentEl;e.empty();e.addClass('pos-side')
   button(e,'search','搜索　⇧⌘K',()=>p.search(),'pos-find')
   this.nav={}
   for(const [key,label,glyph,fn] of [['today','今日','calendar-days',()=>p.today()],['projects','项目','layers',()=>p.go('projects')],['assets','资产','database',()=>{
      if(this.assetList==='all'){
        this.assetsExpanded=!this.assetsExpanded;this.highlight();return
      }
      this.assetsExpanded=true;return p.assets()
   }]]){
      this.nav[key]=button(e,glyph,label,fn,'pos-nav')
   }
   this.sub=div(e,'pos-sub')
   for(const [id,name] of [['all','全部资产'],['recent','最近使用'],['loose','未分类']]){
     this.nav[id]=button(this.sub,'',name,()=>p.assets(id),'pos-nav')
     if(id==='all')p.store.drop(this.nav[id],id)
   }
   p.store.drop(this.nav.assets,'all')
   p.store.drop(this.nav.projects,'projects')
   this.root=div(e,'pos-tree')
   this.tree()
 }
 tree(){if(!this.root)return;this.root.empty();this.p.store.renderTree(this.root);this.highlight()}
 highlight(){
   if(!this.nav)return
   const {page,id}=this.p.current()
   const list=page==='assets'&&['all','recent','loose'].includes(id)
   const topic=page==='assets'&&id?.startsWith('f-')
   const key=['period','blank'].includes(page)?'today':page==='project'?'projects':page
   // Topics share the list renderer. Only entering an asset list opens its navigation.
   if(list&&this.assetList!==id)this.assetsExpanded=true
   if(page!=='assets'&&page!=='graph')this.assetsExpanded=false
   this.assetList=list?id:null
   this.root?.querySelector('.pos-graph-entry')?.toggleClass('selected',page==='graph')
   this.sub.hidden=!this.assetsExpanded
   this.nav.assets.setAttribute('aria-expanded',String(!this.sub.hidden))
   for(const [k,v] of Object.entries(this.nav))v.toggleClass('selected',page==='assets'?list&&(k==='assets'||id===k):key===k)
   for(const el of this.root.querySelectorAll('.pos-topic'))el.toggleClass('is-active',!!topic&&el.dataset.id===id)
 }
}
class Board extends ItemView{
 constructor(l,p){super(l);this.p=p;this.route={page:'today'};this.navigation=true;this.filter='未归档'
   this.edits=new Map()
   this.scope=new Scope(p.app.scope)
   this.scope.register(['Mod'],'n',e=>{
      const {page,id}=this.route
      if(!p.ready||!['assets','project'].includes(page)||!p.store.db.data.folders[id])return
      const keys=p.app.hotkeyManager?.getHotkeys?.('file-explorer:new-file')
      if(keys&&!keys.some(k=>k.key==='N'&&k.modifiers.join()==='Mod'))return
      if(!e.repeat)guard(()=>p.store.newNote(id))()
      return false
   })
 }
 getViewType(){return 'pos-board'}
 getDisplayText(){
    const {page,id}=this.route||{}
    if(page==='graph')return '知识图谱'
    if(page==='period')return '日历回顾'
    return page==='project'?this.p?.tasks.projects.get(id)?.name||'项目':page==='projects'?'项目':page==='assets'?'资产':id&&id!==this.p?.tasks.today()?id:'今日'
 }
 getIcon(){return ({graph:'network',today:'calendar-days',projects:'layers',project:'layers',assets:'database'})[this.route?.page]||'calendar-days'}
 getState(){return this.route}
 async setState(state,result){
    this.persistDraft?.()
    const prev=this.route
    if(state.page==='projects'&&prev.page==='project'){
      const last=this.p.tasks.projects.get(prev.id)
      if(last&&last.status!=='归档'&&this.filter!==last.status)this.filter='未归档'
    }
    this.route={page:state.page||'today',id:state.id,origin:state.origin}
    if(prev.page!==state.page||prev.id!==state.id){this.fold={};this.contentEl.scrollTop=0}
    if(this.p.ready){
      if(this.route.page==='today'&&!this.p.tasks.days.has(this.route.id)){
         if(this.route.id&&this.route.id!==this.p.tasks.today()&&!this.p.calendarData.dates(this.route.id,this.route.id).length)this.route.page='blank'
         else this.route.id=(await this.p.tasks.day(this.route.id)).date
      }
      this.render()
    }
    await super.setState(state,result)
 }
 update(key){
   const {page,id}=this.route,project=key?.startsWith('p-')
   if(page==='today'&&project){this.summary();if(this.record()&&this.tasksEl)this.drawTasks(this.record());return}
   if(page==='projects'&&project){this.gallery();return}
   if(key!==id)return
   const r=this.record()
   if(!r||!this.tasksEl)return this.render()
   this.drawTasks(r)
   if(page==='project')this.drawProjectTop(r)
   for(const section of this.sections)if(section.text!==this.p.tasks.readSection(key,section.title))this.body(section,r)
 }
 record(){const {page,id}=this.route;return page==='today'?this.p.tasks.days.get(id):this.p.tasks.projects.get(id)}
 render(){
   this.persistDraft?.()
   this.persistDraft=null;this.reloadPeriod=null;this.refreshGraph=null
   const e=this.contentEl;e.empty();e.addClass('pos-page')
   if(this.md)this.removeChild(this.md)
   this.md=this.addChild(new Component())
   const p=this.p,{page,id}=this.route
   this.sections=[];this.listEl=this.tasksEl=this.summaryEl=this.galleryEl=null
   this.wrap=div(e,'pos-wrap pos-'+page)
   this.head=div(this.wrap,'pos-head')
   if(page==='graph')require('./uiGraph').render(this)
   if(page==='today')this.daily()
   if(page==='period'||page==='blank')require('./uiPeriod').render(this)
   if(page==='projects')this.projects()
   if(page==='project')this.project()
   if(page==='assets'){
      this.listEl=div(this.wrap,'pos-assets-list');this.list()
   }
   p.highlight()
 }
 title(text,sub){
   const left=div(this.head,'pos-title')
   left.createEl('h1',{text});if(sub)div(left,'pos-subtitle',sub)
   return div(this.head,'pos-tools')
 }
 panel(el,title,key,fold=false){
    const panel=div(el,'pos-panel'),row=div(panel,'pos-h')
    const h=button(row,key,title,()=>{},'pos-heading')
    const tools=div(row,'pos-tools'),body=div(panel,'pos-body')
    if(fold){
       const arrow=tool(row,'chevron-down','折叠或展开',()=>h.click())
       const toggle=()=>{body.hidden=!!this.fold?.[title];arrow.toggleClass('closed',body.hidden);h.setAttribute('aria-expanded',String(!body.hidden))}
       h.onclick=()=>{this.fold??={};this.fold[title]=!this.fold[title];toggle()}
       toggle()
    }else{h.onclick=null;h.tabIndex=-1;h.addClass('static')}
    return {panel,tools,body}
 }
 daily(){
    const p=this.p,d=this.record()
    if(!d)return div(this.wrap,'pos-quiet','请从侧栏打开今日')
    const current=d.date===p.tasks.today()
    const tools=this.title(current?'今日':'每日记录',d.date+'　星期'+'日一二三四五六'[new Date(d.date+'T12:00:00').getDay()])
    if(!current){
       const dates=p.tasks.dates(),index=dates.indexOf(d.date),older=dates[index+1],newer=dates[index-1]
       if(index>=0&&older)tool(tools,'chevron-left','上一条 · '+older,()=>p.today(older))
       button(tools,'corner-up-left','回到今日',()=>p.today(),'pos-back-today')
       if(newer&&newer!==p.tasks.today())tool(tools,'chevron-right','下一条 · '+newer,()=>p.today(newer))
    }
    if(this.route.origin)button(tools,'arrow-left','返回回顾',()=>p.go('period',this.route.origin))
    button(tools,'calendar-days','日历',()=>p.openCalendar(d.date),'pos-calendar-entry')
    button(tools,'history','历史笔记',()=>p.history())
    button(tools,'map','长期规划',()=>p.ws.openLinkText('长期规划.md','',false))
    const grid=div(this.wrap,'pos-grid')
    this.taskPanel(grid,d)
    if(current){
       const side=div(grid,'pos-right')
       this.summaryEl=div(side,'pos-summary');this.summary()
       const quick=this.panel(side,'快捷新建','zap')
       quick.body.addClass('pos-quick')
       button(quick.body,'file-text','新建笔记',()=>p.store.newNote(null,true))
       button(quick.body,'layers','新建项目',()=>p.projectDialog())
       button(quick.body,'network','无关联笔记',()=>p.store.newNote())
    }else grid.addClass('single')
    this.section(d,'工作记录','notebook-pen',true)
    this.section(d,'复盘','pencil-line')
 }
 summary(){
    if(!this.summaryEl)return
    const p=this.p,all=[...p.tasks.projects.values()].filter(r=>r.status==='进行中')
    this.summaryEl.empty()
    const x=this.panel(this.summaryEl,'项目'+(all.length?'（'+all.length+'）':''),'layers')
    if(all.length>4)button(x.tools,'arrow-up-right','查看全部',()=>p.go('projects'),'pos-muted')
    else tool(x.tools,'arrow-up-right','项目总览',()=>p.go('projects'))
    if(!all.length){
       this.summaryEl.addClass('is-empty')
       div(x.body,'pos-quiet',p.tasks.projects.size?'暂无进行中项目':'暂无项目')
    }else this.summaryEl.removeClass('is-empty')
    for(const r of all.slice(0,4)){
       const row=button(x.body,'',r.name,()=>p.openProject(r.id),'pos-small-project')
       row.title=r.name
       progress(row,r,'mini');p.store.drop(row,r.id)
    }
 }
 projects(){
    this.title('项目','管理正在推进的工作')
    const bar=div(this.wrap,'pos-filters')
    bar.setAttribute('role','group');bar.setAttribute('aria-label','项目状态')
    for(const s of ['未归档','进行中','已完成','归档','暂停']){
       const b=button(bar,'',s,()=>{
         this.filter=s
         for(const x of bar.querySelectorAll('.pos-filter')){
           x.toggleClass('selected',x===b)
           x.setAttribute('aria-pressed',String(x===b))
         }
         this.gallery()
       },'pos-filter')
       b.toggleClass('selected',s===this.filter)
       b.setAttribute('aria-pressed',String(s===this.filter))
    }
    button(bar,'plus','新建项目',()=>this.p.projectDialog(),'primary')
    this.galleryEl=div(this.wrap,'pos-grid');this.gallery()
 }
 gallery(){
    if(!this.galleryEl)return
    const el=this.galleryEl,focused=el.ownerDocument.activeElement
    const active=el.contains(focused)?focused.dataset.project:null
    el.empty()
    for(const r of this.p.tasks.projects.values()){
      if(this.filter==='未归档'?r.status==='归档':this.filter!==r.status)continue
      const c=div(el,'pos-panel pos-card');c.tabIndex=0;c.setAttribute('role','button')
      c.dataset.project=r.id
      c.onclick=guard(()=>this.p.openProject(r.id))
      c.onkeydown=e=>{
        if(e.key==='Enter'||e.key===' '){e.preventDefault();if(!e.repeat)c.click();return}
        if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)||e.altKey||e.metaKey||e.ctrlKey)return
        const cols=getComputedStyle(el).gridTemplateColumns.split(' ').length
        const delta={ArrowLeft:-1,ArrowRight:1,ArrowDown:cols,ArrowUp:-cols}[e.key]
        const next=el.children[Array.from(el.children).indexOf(c)+delta]
        if(next){e.preventDefault();next.focus()}
      }
      this.p.store.drop(c,r.id)
      const title=div(c,'pos-card-title');icon(title,'layers')
      const info=div(title,'pos-card-info')
      div(info,'pos-card-name',r.name).title=r.name
      div(info,'pos-goal',r.goal||'　').title=r.goal||''
      if(r.status!=='进行中')div(title,'pos-status',r.status)
      progress(c,r,'pos-wide')
      if(active===r.id)c.focus({preventScroll:true})
    }
    if(!el.childElementCount){
      const empty=this.p.tasks.projects.size===0
      const message=empty?'暂无项目':this.filter==='进行中'?'暂无进行中的项目':'暂无'+this.filter+'的项目'
      const blank=div(el,'pos-empty',message)
      if(!empty){
         const other=this.filter==='未归档'?'归档':'未归档'
         button(blank,'','查看'+other+'项目',()=>Array.from(this.wrap.querySelectorAll('.pos-filter')).find(b=>b.textContent===other)?.click(),'pos-muted')
      }
    }
 }
 drawProjectTop(r){
    this.head.empty()
    const tools=this.title(r.name,r.goal)
    if(r.status!=='进行中')div(tools,'pos-status',r.status)
    button(tools,'pencil','编辑项目',()=>this.p.projectDialog(r),'secondary')
    tool(tools,'file-pen-line','打开项目原文',()=>this.p.edit(r,'任务清单'))
    this.bar.empty();progress(this.bar,r)
 }
 project(){
   const r=this.record()
   if(!r)return div(this.wrap,'pos-quiet','未找到项目，请从画廊重新打开')
   this.bar=div(this.wrap,'pos-bar');this.drawProjectTop(r)
   this.taskPanel(this.wrap,r)
   const x=this.panel(this.wrap,'关联资产','folder',true)
   this.listEl=x.body;this.list()
   this.section(r,'项目记录','calendar-days',true)
 }
 list(){
   const {page,id}=this.route
   if(page==='graph')return this.refreshGraph?.()
   if(!this.listEl||!['assets','project'].includes(page))return
   if(page==='assets'){this.head.empty();this.title(this.p.store.name(id)||'资产')}
   this.listEl.empty()
   this.p.store.renderList(this.listEl,id,page==='project')
 }
 taskPanel(el,r){
   const x=this.panel(el,r.id?'任务清单':'今日任务','list-todo')
   x.panel.addClass('pos-tasks')
   this.count=div(x.tools,'pos-quiet')
   this.count.setAttribute('aria-live','polite')
   if(r.date===this.p.tasks.today())button(x.tools,'link','引用',()=>this.p.link(this.record()),'pos-muted')
   this.tasksEl=x.body;this.drawTasks(r)
   const add=div(x.panel,'pos-add');icon(add,'plus')
   const input=add.createEl('input',{placeholder:'添加任务',attr:{'aria-label':'添加任务'}})
   const key=r.id||r.date,drafts=this.p.drafts
   let observed=input.value=drafts.get(key)||''
   this.persistDraft=input.oninput=()=>{
     if(input.value===observed)return
     observed=input.value
     if(observed)drafts.set(key,observed)
     else drafts.delete(key)
   }
   const save=guard(async()=>{
     if(!input.value.trim()||input.readOnly)return
     input.readOnly=true
     const submitted=input.value
     try{
       await this.p.tasks.add(key,submitted)
       if(drafts.get(key)===submitted)drafts.delete(key)
       observed=input.value=''
       if(input.isConnected)input.focus()
     }finally{input.readOnly=false}
   })
   input.onkeydown=e=>{
     if(e.isComposing||e.keyCode===229)return
     if(e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!e.repeat)save()}
     if(e.key==='Escape'){e.stopPropagation();input.blur()}
     if(e.key==='ArrowUp'&&!input.value){
       const last=x.body.querySelector('.pos-task:last-child .pos-task-label[tabindex]')
       if(last){e.preventDefault();last.focus()}
     }
   }
   add.onclick=e=>{if(!e.target.closest('button'))input.focus()}
   tool(add,'corner-down-left','添加任务',()=>input.value.trim()?save():input.focus())
 }
 drawTasks(r){
   const el=this.tasksEl,p=this.p,key=r.id||r.date,current=r.date===p.tasks.today()
   // Resolve live sources for today's counters only. Older dates use their saved marks.
   const rows=r.tasks.map(t=>{
      if(!current||!t.ref)return t
      const source=p.tasks.projects.get(t.ref)?.tasks.find(x=>x.id===t.id)
      return {...t,refParent:!!source?.parent,missing:!source}
   })
   const {n,d}=stats({tasks:rows})
   this.count.setText(n&&!r.id?d+' / '+n:'')
   // Keep unchanged nodes in place, including an active Chinese input method.
   const active=el.ownerDocument.activeElement
   const focusId=el.contains(active)?active.closest('.pos-task')?.dataset.task:null
   const old=new Map(Array.from(el.children,node=>[node.dataset.task,node]))
   const fields=new Map()
   let index=0
   for(const t of rows){
     const source=t.ref&&p.tasks.projects.get(t.ref)
     const frozen=t.ref&&(!current||t.refParent||t.missing)
     const before=old.get(t.id)
     const signature=JSON.stringify([t.text,t.done,t.indent,t.parent,t.ref,t.missing,t.refParent,source?.name,current])
     const id=key+'|'+t.id
     if(before?.signature===signature){
       if(el.children[index]!==before)el.insertBefore(before,el.children[index]||null)
       index++;old.delete(t.id);continue
     }
     const row=div(el,'pos-task')
     row.dataset.task=t.id;row.signature=signature
     if(el.children[index]!==row)el.insertBefore(row,el.children[index]||null)
     index++
     row.toggleClass('is-done',!!t.done&&!t.parent)

     row.style.paddingLeft='min('+Math.min(90,t.indent*9)+'px,18%)'
     const box=row.createEl('input',{type:'checkbox',attr:{'aria-label':t.text}})
     box.checked=t.done;box.disabled=!!(frozen||t.parent)
     box.onchange=guard(async()=>{
       if(row.classList.contains('is-editing')){box.checked=t.done;return}
       const hadFocus=box===el.ownerDocument.activeElement
       box.disabled=true
       try{
         await p.tasks.toggle(key,t.id,box.checked)
         if(hadFocus&&el.isConnected&&el.ownerDocument.activeElement===el.ownerDocument.body){
           Array.from(el.children).find(node=>node.dataset.task===t.id)?.querySelector('input[type=checkbox]')?.focus({preventScroll:true})
         }
       }catch(e){box.checked=t.done;throw e}
       finally{if(box.isConnected)box.disabled=!!(t.parent||frozen)}
     })
     const label=div(row,'pos-task-label',t.text)
     if(t.parent)row.addClass('parent')
     if(t.ref){
       if(frozen&&current){
         div(row,'pos-ref-state',t.refParent?'已拆分':'原任务缺失')
         if(t.refParent)tool(row,'list-tree','改选子任务',()=>{
           const latest=p.tasks.projects.get(t.ref),parent=latest?.tasks.find(x=>x.id===t.id),choices=[]
           if(!parent?.parent)return new Notice('任务已变化，请重新打开今日')
           for(const child of latest.tasks.slice(latest.tasks.indexOf(parent)+1)){
             if(child.indent<=parent.indent)break
             if(!child.parent&&!this.record().tasks.some(x=>x.id===child.id))
               choices.push({label:child.text,fn:()=>p.tasks.replaceRef(key,t.ref,t.id,child.id)})
           }
           if(!choices.length)return new Notice('所有可执行子任务已在今日清单中')
           pick(p.app,'改选子任务',choices)
         })
         tool(row,'unlink','解除引用',()=>dialog(p.app,'仅解除今日引用？',[],()=>p.tasks.remove(key,t.id),'移除'))
       }else if(source){
         const link=button(row,'link',source.name,()=>p.openProject(t.ref),'pos-source')
         link.setAttribute('aria-label','打开项目 · '+source.name)
       }else div(row,'pos-ref-state','历史引用')
     }
     if(frozen){row.addClass('is-frozen');continue}
     label.tabIndex=0;label.setAttribute('role','button')
     label.setAttribute('aria-label',(t.ref?'编辑项目原任务':'编辑任务')+' · '+t.text)
     const edit=(focus=true)=>this.inlineTask({row,box,label,t,id,key,focus})
     label.onclick=()=>edit()
     row.onkeydown=guard(async e=>{
       if(e.isComposing||e.target.closest('.pos-inline'))return
       if(e.key==='F2'||(e.target===label&&['Enter',' '].includes(e.key))){
         e.preventDefault();e.stopPropagation();edit();return
       }
       if(e.metaKey||e.ctrlKey||e.shiftKey||!['ArrowUp','ArrowDown'].includes(e.key))return
       e.preventDefault();e.stopPropagation()
       const delta=e.key==='ArrowUp'?-1:1
       if(e.altKey){
         await p.tasks.move(key,t.id,delta)
         if(el.isConnected)Array.from(el.children).find(x=>x.dataset.task===t.id)?.querySelector('.pos-task-label')?.focus()
       }else{
         let next=row
         do{next=delta<0?next.previousElementSibling:next.nextElementSibling}while(next&&!next.querySelector('.pos-task-label[tabindex="0"],.pos-inline input'))
         const control=next?.querySelector(e.target===box?'input[type=checkbox]:enabled':'.pos-task-label[tabindex="0"]')
         const fallback=next?.querySelector('.pos-inline input,.pos-task-label[tabindex="0"]')||(!next&&delta>0?el.parentElement.querySelector('.pos-add input'):null)
         ;(control||fallback)?.focus()
       }
     })
     const menu=e=>{
       e.preventDefault()
       const m=new Menu(),add=(title,icon,fn)=>m.addItem(i=>i.setTitle(title).setIcon(icon).onClick(guard(fn)))
       add('编辑','pencil',()=>edit())
       add('上移','arrow-up',()=>p.tasks.move(key,t.id,-1))
       add('下移','arrow-down',()=>p.tasks.move(key,t.id,1))
       if(!t.parent)add(t.ref?'移除今日引用':'移除任务','minus-circle',()=>dialog(p.app,r.id?'从项目计划移除此任务并重新计算进度？':t.ref?'只移除今日引用？':'移除此任务？',[],()=>p.tasks.remove(key,t.id),'移除'))
       require('./actionsForms').styleMenu(m)
       m.showAtMouseEvent(e)
     }
     row.oncontextmenu=e=>{if(!row.classList.contains('is-editing'))menu(e)}
     tool(row,'ellipsis','任务操作',menu).addClass('pos-more')
     if(this.edits.has(id)&&!this.edits.get(id).saving)edit(false)
     if(focusId===t.id)fields.set(t.id,row)
   }
   for(const node of old.values())node.remove()
   const replaced=fields.get(focusId)
   if(replaced&&el.isConnected){
     const target=replaced.querySelector('.pos-inline input')||replaced.querySelector('.pos-task-label[tabindex]')
     target?.focus({preventScroll:true})
   }
 }
 inlineTask({row,box,label,t,id,key,focus}){
   const existing=row.querySelector('.pos-inline input')
   if(existing){if(focus)existing.focus();return}
   const state=this.edits.get(id)||{text:t.text,original:t.text,ref:t.ref}
   this.edits.set(id,state)
   row.addClass('is-editing');box.disabled=true
   label.hidden=true;label.tabIndex=-1
   const editor=div(row,'pos-inline')
   const input=editor.createEl('input',{type:'text',value:state.text,attr:{'aria-label':t.ref?'同步编辑项目原任务':'编辑任务'}})
   input.value=state.text
   input.oninput=()=>{state.text=input.value;input.setCustomValidity('')}
   const finish=()=>{
     this.edits.delete(id)
     if(!row.isConnected)return
     editor.remove();row.removeClass('is-editing')
     label.hidden=false;label.tabIndex=0;box.disabled=!!t.parent
     label.focus({preventScroll:true})
   }
   const cancel=()=>{if(!state.saving)finish()}
   const save=guard(async()=>{
     if(state.saving)return
     const text=state.text=input.value.trim()
     if(!text){input.setCustomValidity('请输入任务内容。移除任务请使用任务菜单。');input.reportValidity();return}
     if(text===state.original||text===t.text){finish();return}
     const live=this.record()?.tasks.find(x=>x.id===t.id)
     const current=live?.ref?this.p.tasks.projects.get(live.ref)?.tasks.find(x=>x.id===t.id):live
     if(!current||live.ref!==state.ref||current.text!==state.original){
       new Notice('原任务已变化。请复制草稿后按 Esc，再核对最新任务。')
       input.focus();return
     }
     state.saving=input.readOnly=true
     try{
       await this.p.tasks.edit(key,t.id,text)
       finish()
     }finally{state.saving=input.readOnly=false}
   })
   input.onkeydown=e=>{
     if(e.isComposing||e.keyCode===229)return
     if(e.key==='Enter'||e.key==='Escape'){
       e.stopPropagation();e.preventDefault()
       if(e.key==='Escape')cancel()
       else if(!e.repeat)save()
     }
   }
   tool(editor,'check',t.ref?'保存到项目原任务 · Enter':'保存 · Enter',save)
   tool(editor,'x','取消 · Esc',cancel)
   if(focus){input.focus();input.select()}
 }
 section(r,title,key,fold=false){
   const x=this.panel(this.wrap,title,key,fold)
   const s={title,el:x.body}
   this.sections.push(s);x.body.addClass('pos-prose')
   const write=button(x.tools,'square-pen','编辑',()=>this.p.edit(r,title),'pos-write pos-muted')
   write.setAttribute('aria-label','在原生编辑器中编辑'+title)
   this.body(s,r)
 }
 body(s,r){
    const text=s.text=this.p.tasks.readSection(r.id||r.date,s.title)
    const e=s.el;e.empty()
    if(s.component)this.md.removeChild(s.component)
    s.component=this.md.addChild(new Component())
    if(text)MarkdownRenderer.render(this.app,text,e,r.file.path,s.component)
    else button(e,'',s.title==='复盘'?'今天完成了什么？有哪些问题？明天的重点是什么？':s.title==='项目记录'?'写下关键结论、决策或下一步…':'记录工作进展、想法或链接…',()=>this.p.edit(r,s.title),'pos-placeholder')
    e.onclick=guard(ev=>{
      const a=ev.target.closest('a.internal-link')
      if(a){ev.preventDefault();return this.p.ws.openLinkText(a.dataset.href,r.file.path,ev.metaKey)}
      if(!ev.target.closest('a,button,input,select,textarea,summary,audio,video')&&!e.ownerDocument.getSelection()?.toString())return this.p.edit(r,s.title)
    })
 }
}
module.exports={Side,Board,dialog,pick,guard,stats}
