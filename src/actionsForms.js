'use strict'
// Reuse Obsidian's native modal stack, suggestion navigation and context menus.
// Only Personal OS surfaces are marked, so host and third-party modals are untouched.
const {Modal,SuggestModal,Notice,setIcon}=require('obsidian')
const path=require('path')

function stylePicker(m,title){
  m.modalEl?.classList.add('pos-picker')
  m.inputEl?.closest('.prompt')?.classList.add('pos-picker')
  m.inputEl?.setAttribute('aria-label',title)
  m.emptyStateText='没有匹配的结果'
  m.setInstructions?.([
    {command:'↑ ↓',purpose:'选择'},
    {command:'↵',purpose:'确认'},
    {command:'Esc',purpose:'取消'}
  ])
  return m
}
function styleMenu(m){
  const node=m.dom||m.menuEl||m.containerEl
  node?.classList?.add('pos-menu')
  return m
}
const lower=s=>s.normalize('NFKC').toLowerCase()
function pick(app,label,choices){
  if(!choices.length)return new Notice('暂无可选项')
  const indexed=choices.map(x=>({x,key:lower(x.label)}))
  const modal=new class extends SuggestModal{
    getSuggestions(q){
      const words=lower(q).trim().split(/\s+/)
      return indexed.filter(({key})=>words.every(w=>key.includes(w))).map(({x})=>x)
    }
    renderSuggestion(x,el){
      const date=label==='打开每日记录'&&/^\d{4}-\d\d-\d\d$/.test(x.label)
      const sep=label==='引用项目任务'?x.label.indexOf('　·　'):-1
      el.classList.add('pos-choice')
      setIcon(el.createSpan({cls:'pos-choice-icon'}),date?'calendar-days':label==='关联项目'?'layers':'list-todo')
      const content=el.createDiv('pos-choice-label')
      if(sep>0){
        content.createDiv({cls:'pos-choice-name',text:x.label.slice(sep+3)})
        content.createDiv({cls:'pos-choice-detail',text:x.label.slice(0,sep)})
      }else content.setText(x.label)
      if(date){
        const d=new Date(x.label+'T12:00:00')
        el.createSpan({cls:'pos-choice-date',text:'星期'+'日一二三四五六'[d.getDay()]})
      }
    }
    async onChooseSuggestion(x){
      try{await x.fn()}catch(e){new Notice(e.message||String(e),7000)}
    }
  }(app)
  modal.setPlaceholder(label)
  stylePicker(modal,label).open()
}
function formModal(app,{title,fields,submit,action,danger,cancelled}){
  const m=new Modal(app)
  m.modalEl.classList.add('pos-dialog')
  if(danger)m.modalEl.classList.add('pos-confirm')
  m.setTitle(title)
  const form=m.contentEl.createEl('form',{cls:'pos-form'})
  form.noValidate=true
  const controls=fields.map(({name,value,options,hint,optional,placeholder})=>{
    const label=form.createEl('label',{cls:'pos-field'})
    const line=label.createSpan({cls:'pos-field-title',text:name})
    if(optional)line.createSpan({cls:'pos-optional',text:'选填'})
    const c=label.createEl(options?'select':'input')
    if(options){
      for(const text of options)c.createEl('option',{text,value:text})
    }else{
      c.type='text';c.spellcheck=false;c.autocomplete='off'
      c.placeholder=placeholder||''
    }
    c.value=value??''
    c.setAttribute('aria-label',name)
    c.setAttribute('aria-required',String(!optional))
    if(hint)label.createSpan({cls:'pos-field-hint',text:hint})
    return c
  })
  const error=form.createDiv({cls:'pos-form-error',attr:{role:'alert'}})
  function reset(){
    for(const c of controls)c.removeAttribute('aria-invalid')
    error.empty()
  }
  function feedback(text,c){
    error.setText(text)
    if(c){c.setAttribute('aria-invalid','true');c.focus()}
  }
  const row=form.createDiv('modal-button-container')
  const cancel=row.createEl('button',{text:'取消',type:'button'})
  const ok=row.createEl('button',{type:'submit',text:action,cls:danger?'mod-warning':'mod-cta'})
  // Obsidian createEl does not apply top-level type to buttons.
  // Otherwise the first button (Cancel) handles implicit Enter submits.
  cancel.type='button'
  ok.type='submit'
  let busy=false,closed=false,composing=false
  m.onClose=()=>{closed=true;cancelled?.()}
  cancel.onclick=()=>m.close()
  form.oninput=reset
  form.oncompositionstart=()=>{composing=true}
  form.oncompositionend=()=>{composing=false}
  form.onkeydown=e=>{
    if(e.key!=='Enter')return
    e.stopPropagation()
    if(composing||e.isComposing||e.keyCode===229)return
    if(e.repeat||busy||closed){e.preventDefault();return}
    if(e.target.tagName==='INPUT'&&e.target.type==='text'){
      e.preventDefault()
      form.requestSubmit(ok)
    }
  }
  form.onsubmit=async e=>{
    e.preventDefault()
    if(busy||closed||composing)return
    reset()
    const values=controls.map(c=>c.value.trim())
    for(let i=0;i<fields.length;i++){
      const {name,optional,validate}=fields[i]
      const issue=!optional&&!values[i]?'请填写'+name:validate?.(values[i])
      if(issue)return feedback(issue,controls[i])
    }
    busy=true
    form.setAttribute('aria-busy','true')
    for(const c of [...controls,cancel,ok])c.disabled=true
    const timer=setTimeout(()=>{if(!closed)ok.setText('处理中…')},300)
    try{
      await submit(values)
      if(!closed)m.close()
    }catch(e){
      const text=e.message||String(e)
      if(closed)new Notice(text,7000)
      else{
        busy=false
        form.removeAttribute('aria-busy')
        for(const c of [...controls,cancel,ok])c.disabled=false
        ok.setText(action)
        feedback(text,controls[0])
      }
    }finally{clearTimeout(timer)}
  }
  m.open()
  const first=controls[0]
  if(!first){cancel.focus();return m}
  first.focus()
  if(first.type==='text'&&first.value){
    first.setSelectionRange(0,fields[0].selectEnd??first.value.length)
  }
  return m
}

function dialog(app,title,fields,fn,action='保存'){
  const defs=fields.map(([name,value,options])=>({
    name,value,options,optional:name==='目标'||name.startsWith('摘要'),
    placeholder:({'项目名称':'输入项目名称','目标':'用一句话描述预期成果','任务内容':'输入任务内容'})[name],
    validate:name==='项目名称'?s=>{
      if(s.length>=100)return '项目名称应少于 100 个字符'
      if(s.startsWith('.')||/[\\/:*?"<>|#^\[\]]/.test(s))return '项目名称不能以点开头，也不能包含路径分隔符或链接标记'
    }:undefined
  }))
  if(title==='新建项目'&&action==='保存')action='创建项目'
  return formModal(app,{title,fields:defs,action,danger:action==='移除',submit:fn})
}

function prompt(app,title,value='',confirm='确定',danger=false){
  const rename=title==='重命名文件'
  const external=title.includes('绝对路径')
  const suffix=rename?path.extname(value):''
  const name=external?'本机绝对路径':rename?'文件名称':title.includes('专题')?'专题名称':'笔记名称'
  const fields=value===null?[]:[{
    name,value,
    selectEnd:rename?value.length-suffix.length:undefined,
    hint:external?'保留文件原位置，只添加访问入口。':suffix?'保留扩展名 '+suffix:undefined,
    placeholder:external?'/Users/…':'输入'+name,
    validate(s){
      if(external)return path.isAbsolute(s)?'':'请输入以 / 开头的本机路径'
      if(s.startsWith('.')||/[\\/:\x00-\x1f]/.test(s))return '名称不能以点开头，也不能包含 /、反斜杠或冒号'
      if(rename&&path.extname(s)!==suffix)return suffix?'请保留扩展名 '+suffix:'请勿添加扩展名'
    }
  }]
  return new Promise(resolve=>formModal(app,{
    title:external?'添加外部入口':title,fields,action:confirm,danger,
    cancelled:()=>resolve(null),
    submit:values=>resolve(value===null?true:values[0])
  }))
}
module.exports={dialog,pick,prompt,styleMenu,stylePicker}
