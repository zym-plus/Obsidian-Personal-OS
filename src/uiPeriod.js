'use strict'
const {Component,MarkdownRenderer,Notice,setIcon}=require('obsidian')
const weekday=d=>'星期'+'日一二三四五六'[new Date(d+'T12:00:00Z').getUTCDay()]
const label=d=>d+'　'+weekday(d)
function btn(el,icon,text,fn,cls=''){
 const b=el.createEl('button',{type:'button',cls:'pos-b '+cls})
 if(icon)setIcon(b.createSpan('pos-icon'),icon)
 b.createSpan({text})
 b.onclick=async()=>{try{await fn()}catch(e){new Notice(e.message)}}
 return b
}
function header(v,title,sub,date){
 const bar=v.title(title,sub),p=v.p
 btn(bar,'calendar-days','日历',()=>p.openCalendar(date),'pos-calendar-entry')
 btn(bar,'history','历史笔记',()=>p.history())
 btn(bar,'calendar-check','回到今日',()=>p.today(),'pos-back-today')
}
function blank(v,date,origin){
 header(v,'每日记录',label(date),date)
 const area=v.wrap.createDiv('pos-no-date')
 area.createDiv({text:'这一天还没有记录'})
 btn(area,'plus',date>v.p.tasks.today()?'安排这一天':'新建当天记录',()=>v.p.today(date,origin),'secondary')
}
function section(el,title,icon){
 const box=el.createDiv('pos-range-section')
 const h=box.createEl('h3',{text:title})
 const i=h.createSpan('pos-icon');setIcon(i,icon);h.prepend(i)
 return box
}
function body(v,box,r,text,child){
 const el=box.createDiv('pos-range-prose')
 el.onclick=ev=>{
   const link=ev.target.closest('a.internal-link')
   if(link){ev.preventDefault();ev.stopPropagation();v.p.ws.openLinkText(link.dataset.href,r.file.path,ev.metaKey)}
 }
 el.addEventListener('click',ev=>{if(ev.target.closest('input[type=checkbox],.task-list-label')){ev.preventDefault();ev.stopImmediatePropagation()}},true)
 MarkdownRenderer.render(v.app,text,el,r.file.path,child).then(()=>{
    for(const x of el.querySelectorAll('input[type=checkbox]'))x.disabled=true
 }).catch(()=>el.setText(text))
}
function card(v,r,container,mode,child){
 const p=v.p,day=r.date
 const box=container.createDiv('pos-panel pos-range-card')
 box.dataset.date=day
 const head=box.createDiv('pos-range-top')
 const rangeId=v.route.id
 btn(head,'calendar-days',label(day),()=>p.calendarDay(day,rangeId),'pos-range-date')
 if(day===p.tasks.today())head.createSpan({cls:'pos-range-today',text:'今天'})
 btn(head,'arrow-up-right','打开当天',()=>p.calendarDay(day,rangeId),'pos-muted')
 if(mode==='全部'||mode==='任务'){
   const tasks=section(box,'任务','list-todo')
   const leaves=r.tasks.filter(x=>!x.parent&&!x.missing&&!x.refParent)
   if(leaves.length)tasks.querySelector('h3').createSpan({cls:'pos-quiet',text:leaves.filter(x=>x.done).length+' / '+leaves.length})
   if(!r.tasks.length)tasks.createDiv({cls:'pos-quiet',text:'未安排任务'})
   for(const item of r.tasks){
     const row=tasks.createDiv('pos-range-item')
     row.style.paddingInlineStart=Math.min(80,item.indent*8)+'px'
     const icon=row.createSpan('pos-icon');setIcon(icon,item.parent?'list':item.done?'check-square':'square')
     row.toggleClass('done',item.done&&!item.parent)
     row.createSpan({cls:'pos-range-text',text:item.text})
     if(item.missing||item.refParent)row.createSpan({cls:'pos-muted',text:item.missing?'原任务已失效':'项目父任务'})
     const project=p.tasks.projects.get(item.ref)
     if(project)btn(row,'link',project.name,()=>p.openProject(project.id),'pos-source')
   }
 }
 for(const [title,icon,text] of [['工作记录','notebook-pen',r.work],['复盘','pencil-line',r.review]]){
    if(mode!=='全部'&&mode!==title)continue
    const el=section(box,title,icon)
    if(text)body(v,el,r,text,child)
    else el.createDiv({cls:'pos-quiet',text:'尚未填写'})
 }
}
function render(v){
 const {id,page,origin}=v.route
 if(page==='blank')return blank(v,id,origin)
 const [start,end]=id.split(':')
 const p=v.p,now=p.tasks.today()
 header(v,'日历回顾',start+'  至  '+end,now>=start&&now<=end?now:start)
 const controls=v.wrap.createDiv('pos-range-controls')
 const list=v.wrap.createDiv('pos-range-list')
 const pager=v.wrap.createDiv('pos-range-pager')
 const state=v.periodState?.id===id?v.periodState:{id,index:0,mode:'全部'}
 v.periodState=state
 const chips=[]
 for(const mode of ['全部','任务','工作记录','复盘']){
   chips.push(btn(controls,'',mode,()=>{state.mode=mode;state.index=0;load();v.contentEl.scrollTop=0},'pos-filter'))
 }
 const count=controls.createSpan('pos-quiet')
 let generation=0,child
 const host=v.md
 async function load(){
   if(v.md!==host)return
   const token=++generation
   const dates=p.calendarData.dates(start,end)
   const size=7,max=Math.ceil(dates.length/size)
   state.index=Math.min(state.index,Math.max(0,max-1))
   const pageDates=dates.slice(state.index*size,state.index*size+size)
   const rows=await Promise.allSettled(pageDates.map(d=>p.calendarData.read(d)))
   if(v.md!==host||generation!==token||p.closed)return
   if(child)host.removeChild(child)
   child=host.addChild(new Component())
   list.empty();pager.empty()
   for(const b of chips){
      b.toggleClass('selected',b.textContent===state.mode)
      b.setAttribute('aria-pressed',String(b.textContent===state.mode))
   }
   count.setText(dates.length+' 天有记录')
   if(!dates.length){
     const empty=list.createDiv('pos-no-date')
     empty.createDiv({text:'这段时间还没有每日记录'})
     btn(empty,'calendar-days','重新选择日期',()=>p.openCalendar(start),'secondary')
   }
   rows.forEach((entry,i)=>{
     if(entry.status==='fulfilled'&&entry.value)card(v,entry.value,list,state.mode,child)
     else btn(list,'refresh-cw',pageDates[i]+' 暂时无法读取，重试',load)
   })
   if(max>1){
     if(state.index)btn(pager,'chevron-left','较新记录',()=>{state.index--;load();v.contentEl.scrollTop=0})
     pager.createSpan({text:(state.index+1)+' / '+max})
     if(state.index<max-1)btn(pager,'chevron-right','更早记录',()=>{state.index++;load();v.contentEl.scrollTop=0})
   }
 }
 v.reloadPeriod=load
 load().catch(e=>new Notice(e.message))
}
module.exports={render}
