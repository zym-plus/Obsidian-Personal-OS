'use strict'
// The document stays a native Obsidian editor. Decoration ranges never enter Markdown.
const {editorInfoField,editorLivePreviewField,setIcon,Notice}=require('obsidian')
const {WidgetType,Decoration,ViewPlugin,EditorView}=require('@codemirror/view')
const sections={
 day:[['今日任务','list-todo','点击添加第一项任务…'],['工作记录','notebook-pen','写下进展、想法或需要跟进的事…'],['复盘','pencil-line','今天有什么收获？下一步准备做什么？']],
 project:[['任务清单','list-todo','添加第一项可执行任务…'],['项目记录','notebook-pen','写下进展、决策或遇到的问题…']],
 plan:[['方向','compass','想把时间投入到哪里？'],['当前目标','target','写下这个阶段的目标…'],['关联项目','layers','输入 [[ 链接项目，或从右侧选择']]
}
const kind=f=>!f?'':/^每日记录\/.*\d{4}-\d\d-\d\d\.md$/.test(f.path)?'day':f.path.startsWith('项目管理/')?'project':f.path==='长期规划.md'?'plan':f.path.startsWith('全部资产/')?'note':''
const info=state=>state.field(editorInfoField,false)
function locate(editor,plugin,title,insert){
 const lines=editor.getValue().split('\n')
 const {start,end}=plugin.tasks.sectionRange(lines,title)
 if(start<0)return new Notice('未找到「'+title+'」')
 let at=end-1
 while(at>=start&&!lines[at].trim())at--
 const prev=lines[at]
 const pos={line:at,ch:prev.length}
 const text='\n'+insert
 editor.replaceRange(text,pos)
 const target={line:at+1,ch:insert.length}
 editor.setCursor(target);editor.scrollIntoView({from:target,to:target},true);editor.focus()
}
class Adornment extends WidgetType{
 constructor(icon,text,action){super();Object.assign(this,{icon,text,action})}
 eq(o){return this.icon===o.icon&&this.text===o.text&&!this.action&&!o.action}
 toDOM(cm){
   const el=cm.dom.ownerDocument.createElement(this.action?'button':'span')
   el.className=this.action?'pos-inline-action':this.icon?'pos-inline-icon':'pos-inline-day'
   if(this.icon)setIcon(el,this.icon)
   if(this.action){
     el.type='button';el.setAttribute('aria-label',this.text)
     el.onmousedown=e=>e.preventDefault()
     if(this.text==='引用项目任务'){el.classList.add('pos-inline-ref');el.createSpan({text:'引用'})}
     el.onclick=async e=>{e.preventDefault();e.stopPropagation();try{await this.action(cm)}catch(error){new Notice(error.message||String(error))}}
   }else if(this.text)el.textContent=this.text
   return el
 }
}
function decorate(view,p){
 const s=view.state,doc=s.doc,file=info(s)?.file,k=kind(file)
 if(!k||!s.field(editorLivePreviewField,false))return Decoration.none
 const out=[]
 const line=(n,cls,extra={})=>out.push(Decoration.line({attributes:{class:'pos-ln '+cls,...extra}}).range(doc.line(n+1).from))
 const widget=(pos,icon,text,action,side=1)=>out.push(Decoration.widget({widget:new Adornment(icon,text,action),side}).range(pos))
 if(k==='note'){
   if(doc.length&&!/^# /.test(doc.line(1).text))line(0,'pos-note-start')
   if(!doc.length)line(0,'pos-note-blank',{'data-prompt':'开始写作，输入 [[ 关联笔记或资料…'})
   return Decoration.set(out,true)
 }
 const lines=doc.toString().split('\n')
 const title=lines.findIndex(l=>/^# [^#]/.test(l))
 if(title>=0){
   line(title,'pos-doc-title')
   if(k==='day'){
     const d=new Date(file.basename+'T12:00:00')
     if(!isNaN(d))widget(doc.line(title+1).to,'',(file.basename===p.tasks.today()?'今天 · ':'')+'星期'+'日一二三四五六'[d.getDay()])
   }
 }
 for(const [name,ico,hint] of sections[k]){
   const {start,end}=p.tasks.sectionRange(lines,name)
   if(start<1)continue
   const h=doc.line(start),isTask=name==='今日任务'||name==='任务清单'
   let last=end-1
   while(last>=start&&!lines[last].trim())last--
   const blank=last<start
   const final=blank?Math.min(start,end-1):last
   const focused=s.selection.main.head>=h.from&&s.selection.main.head<=doc.line(end).to
   const focus=focused?' pos-writing':''

   line(start-1,'pos-section-head'+focus+(final===start-1?' pos-section-last':''),{'data-section':name})
   widget(h.from,ico,'',null,-1)
   if(isTask){
     if(k==='day'&&file.basename===p.tasks.today())widget(h.to,'link','引用项目任务',async cm=>{
       const v=info(cm.state)
       await v.save?.()
       if(v.file===file)p.link(await p.tasks.day(file.basename))
     })
     widget(h.to,'plus','添加任务',cm=>locate(info(cm.state).editor,p,name,'- [ ] '))
   }
   else if(name==='关联项目')widget(h.to,'link','选择项目',cm=>{
      const {pick}=require('./ui'),origin=info(cm.state)
      const items=Array.from(p.tasks.projects.values(),r=>({label:r.name,fn:()=>{
        if(info(cm.state)?.file!==file||!cm.dom.isConnected)return
        locate(origin.editor,p,name,'- '+p.app.fileManager.generateMarkdownLink(r.file,file.path))
      }}))
      if(!items.length)return new Notice('暂无可关联的项目')
      pick(p.app,'关联项目',items)
   })

   for(let n=start;n<=final;n++){
      const attrs=blank?{'data-prompt':hint,'data-pos-empty':name}:{}
      if(isTask&&/^\s*[-+*] \[[ xX]\]/.test(lines[n])){
        const suffix=lines[n].match(/\s+(?:<!--\s*ref:(p-[a-zA-Z0-9-]+)\s*-->\s+)?\^t-[a-zA-Z0-9-]+\s*$/)
        const l=doc.line(n+1)
        if(suffix&&!s.selection.ranges.some(r=>r.from<=l.to&&r.to>=l.from)){
           const project=p.tasks.projects.get(suffix[1])
           const ref=suffix[1]?new Adornment('link',project?'打开项目 · '+project.name:'查看来源项目',async cm=>{
             await info(cm.state)?.save?.()
             if(!p.tasks.projects.has(suffix[1]))return new Notice('未找到原项目')
             await p.openProject(suffix[1])
           }):undefined
           out.push(Decoration.replace({widget:ref}).range(l.from+suffix.index,l.to))
        }
      }
      line(n,'pos-section-text'+focus+(n===final?' pos-section-last':'')+(blank?' pos-empty-line':'')+(final===start?' pos-single-line':'')+(isTask?' pos-check-line':''),attrs)
   }
   for(let n=final+1;n<end;n++)if(!lines[n])line(n,'pos-between')
 }
 return Decoration.set(out,true)
}
function install(p){
 p.registerEditorExtension(EditorView.domEventHandlers({
    mousedown(event,cm){
      const target=event.target.closest?.('.pos-empty-line[data-pos-empty]')
      if(!target||event.button!==0||event.shiftKey||event.metaKey||event.altKey)return false
      const ed=info(cm.state)?.editor,name=target.dataset.posEmpty
      if(!ed)return false
      event.preventDefault()
      if(target.classList.contains('pos-check-line'))locate(ed,p,name,'- [ ] ')
      else {
        const {start}=p.tasks.sectionRange(ed.getValue().split('\n'),name)
        if(start>=0){ed.setCursor({line:start,ch:0});ed.focus()}
      }
      return true
    }
 }))
 p.registerEditorExtension(ViewPlugin.fromClass(class{
    constructor(view){this.rebuild(view)}
    rebuild(view){this.current=info(view.state)?.file?.path;this.decorations=decorate(view,p)}
    update(u){
      if(this.current!==info(u.state)?.file?.path||u.docChanged||u.startState.field(editorLivePreviewField,false)!==u.state.field(editorLivePreviewField,false)||
        (u.selectionSet&&u.startState.doc.lineAt(u.startState.selection.main.head).number!==u.state.doc.lineAt(u.state.selection.main.head).number))this.rebuild(u.view)
    }
 },{decorations:x=>x.decorations}))
 p.registerMarkdownPostProcessor((el,ctx)=>{
    const file=p.app.vault.getAbstractFileByPath(ctx.sourcePath)
    const k=kind(file)
    if(!sections[k])return
    for(const h of el.querySelectorAll('h2[data-heading]')){
      const item=sections[k].find(x=>x[0]===h.dataset.heading)
      if(!item||h.querySelector('.pos-read-icon')||h.closest('.markdown-embed'))continue
      const icon=h.createSpan('pos-read-icon');setIcon(icon,item[1])
      h.prepend(icon)
      const edit=h.createEl('button',{cls:'pos-read-edit',attr:{'aria-label':'编辑'+item[0]}})
      setIcon(edit,'square-pen')
      edit.onclick=async e=>{
        e.preventDefault();e.stopPropagation()
        const target=p.ws.getLeavesOfType('markdown').find(l=>l.view?.contentEl?.contains(h))
        if(!target||target.view.file!==file)return
        p.ws.setActiveLeaf(target,{focus:true})
        await p.edit({file},item[0])
      }
    }
 })
 function decorateViews(){
    for(const l of p.ws.getLeavesOfType('markdown')){
      const v=l.view,k=kind(v.file)
      if(!v.containerEl)continue
      if(k)v.containerEl.dataset.posDoc=k
      else delete v.containerEl.dataset.posDoc
    }
 }
 p.registerEvent(p.ws.on('file-open',decorateViews))
 p.registerEvent(p.ws.on('layout-change',decorateViews))
 p.registerEvent(p.app.vault.on('rename',decorateViews))
 p.ws.onLayoutReady(decorateViews)
 p.register(()=>document.querySelectorAll('[data-pos-doc]').forEach(el=>delete el.dataset.posDoc))
}
module.exports={install,kind}
