'use strict'
const {Menu,Notice,setIcon,FuzzySuggestModal}=require('obsidian')
const {shell,webUtils}=require('electron')
const path=require('path'), fs=require('fs').promises
const AssetStore=require('./assetStore')
const prompt=(...args)=>require('./actionsForms').prompt(...args)
const system=new Set(['all','recent','loose',null,undefined,''])
const target=id=>system.has(id)?null:id
const fold=x=>x.normalize('NFC').toLowerCase()
const alertError=e=>new Notice(e.message||String(e),8000)
const run=fn=>async(...args)=>{try{return await fn(...args)}catch(e){alertError(e)}}
function icon(el,id){const s=el.createSpan(); setIcon(s,id);return s}
const formats=[
  ['pdf','file-type'],['md txt doc docx odt pages rtf','file-text'],
  ['csv tsv xls xlsx ods numbers','sheet'],['ppt pptx odp key','presentation'],
  ['png jpg jpeg webp avif gif heic tiff bmp svg','image'],['zip gz rar tar xz bz2 7z','file-archive'],
  ['mp3 aac wav flac m4a ogg','music'],['mp4 mkv mov avi webm','film'],
  ['py html css js ts json xml java c cpp h sql yml yaml ipynb','file-code']
]
const iconsByType=new Map(formats.flatMap(([types,icon])=>types.split(' ').map(t=>[t,icon])))
function assetIcon(a){
  if(a.missing)return 'file-warning'
  if(a.external)return 'external-link'
  if(a.kind==='知识')return 'book-open'
  return iconsByType.get(path.extname(a.path).slice(1).toLowerCase())||'file'
}
function action(el,ico,label,fn,hide=false){
  const b=el.createEl('button',{cls:'pos-a-btn',attr:{'aria-label':label}})
  if(ico)icon(b,ico)
  if(!hide)b.createSpan({text:label})
  else b.title=label
  b.onclick=run(e=>{e.stopPropagation();return fn(e)})
  return b
}
function menu(e,items){
  e.preventDefault();e.stopPropagation()
  const m=new Menu()
  for(const item of items){
    if(item==='divider'){m.addSeparator();continue}
    if(item)m.addItem(i=>{
      if(item[0])i.setIcon(item[0])
      if(item[3]==='danger')i.setWarning?.(true)
      i.setTitle(item[1]).onClick(run(item[2]))
    })
  }
  require('./actionsForms').styleMenu(m)
  if(e.type==='keydown'||(e.type==='click'&&e.detail===0)){
    const r=e.currentTarget.getBoundingClientRect()
    m.showAtPosition({x:r.left+8,y:r.bottom})
  }else m.showAtMouseEvent(e)
}
function pick(app,title,items,callback){
  if(!items.length)return new Notice('暂无可选项')
  const m=new FuzzySuggestModal(app)
  m.getItems=()=>items
  m.getItemText=item=>item.name
  m.onChooseItem=run(callback)
  m.setPlaceholder(title);require('./actionsForms').stylePicker(m,title);m.open()
}
function moveFocus(e,row,selector,open,context,extra={}){
  if(e.target!==row||e.altKey||e.metaKey||e.ctrlKey||e.isComposing)return
  const commands={
    Enter:open,' ':open,ContextMenu:context,F10:e.shiftKey&&context,
    ArrowUp:()=>row.previousElementSibling?.matches(selector)&&row.previousElementSibling.focus(),
    ArrowDown:()=>row.nextElementSibling?.matches(selector)&&row.nextElementSibling.focus(),
    Home:()=>row.parentElement.querySelector(selector)?.focus(),
    End:()=>Array.from(row.parentElement.querySelectorAll(selector)).at(-1)?.focus(),
    ...extra
  }
  const fn=commands[e.key]
  if(typeof fn!=='function')return
  e.preventDefault();e.stopPropagation()
  if(!e.repeat||e.key.startsWith('Arrow'))fn(e)
}
function fileSize(bytes){
  if(!Number.isFinite(bytes))return '—'
  const exp=Math.max(0,Math.min(4,Math.floor(Math.log2(bytes||1)/10)))
  return Number((bytes/1024**exp).toFixed(exp?1:0))+' '+['B','KB','MB','GB','TB'][exp]
}
const mime='application/x-personal-os-asset'
const treeMime='application/x-personal-os-folder'
class Assets{
  constructor(plugin){
    this.plugin=plugin;this.app=plugin.app;this.vault=this.app.vault
    this.db=new AssetStore(this.vault.adapter.getBasePath())
    this.expanded=new Set()
    this.settings=new Map()
  }
  async init(){
    await this.db.init()
    const changed=new Set(),removed=new Set()
    const entry=f=>({path:f.path,...f.stat})
    let timer
    const schedule=(f,old=null,del=false)=>{
      if(old?.startsWith('全部资产/')){
        const a=this.db.paths.get(fold(old))
        if(a&&f.path.startsWith('全部资产/'))this.db.rename(a.id,f.path).catch(alertError)
        else removed.add(old)
      }
      if(f.path.startsWith('全部资产/')&&f.stat)(del?removed:changed).add(f.path)
      if(!changed.size&&!removed.size)return
      clearTimeout(timer)
      timer=setTimeout(run(async()=>{
        const updates=Array.from(changed,p=>this.vault.getAbstractFileByPath(p)).filter(Boolean).map(entry)
        const deletes=[...removed];removed.clear();changed.clear()
        await this.db.reconcile(updates,deletes)
        this.plugin.refreshAssets()
      }),350)
    }
    const on=(event,fn)=>this.plugin.registerEvent(this.vault.on(event,fn))
    this.plugin.register(()=>{clearTimeout(timer);this.hideDropHint()})
    on('create',f=>schedule(f));on('modify',f=>schedule(f));on('delete',f=>schedule(f,null,true));on('rename',(f,p)=>schedule(f,p))
    this.app.workspace.onLayoutReady(run(async()=>{
      const files=this.vault.getFiles().filter(f=>f.path.startsWith('全部资产/')).map(entry)
      if(await this.db.reconcile(files,[],true))this.plugin.refreshAssets()
    }))
  }
  name(id){
    if(system.has(id))return ({recent:'最近使用',loose:'未分类'})[id]||'全部资产'
    const names=[],seen=new Set()
    while(this.db.data.folders[id]&&!seen.has(id)){
      seen.add(id);const f=this.db.folderBy(id);names.unshift(f.name);id=f.parent
    }
    return names.join(' / ')||'目录已移除'
  }
  search(q){
    return Object.values(this.db.data.folders).filter(f=>!f.id.startsWith('p-')&&fold(f.name).includes(fold(q))).map(f=>({label:'专题 · '+this.name(f.id),open:()=>this.revealTopic(f.id)})).concat(
      this.db.search(q).map(a=>({label:'资产 · '+path.basename(a.path),open:run(()=>this.open(a)),locate:()=>shell.showItemInFolder(this.db.abs(a.path))})))
  }
  async revealTopic(id){
    const folders=this.db.data.folders,seen=new Set()
    for(let parent=folders[id]?.parent;parent&&!seen.has(parent);parent=folders[parent]?.parent){
      seen.add(parent);this.expanded.add(parent)
    }
    await this.plugin.assets(id)
    for(const {view} of this.plugin.sides()){
      view.tree?.()
      const selected=view.root?.querySelector('.pos-topic.is-active')
      if(selected)selected.ownerDocument.defaultView.requestAnimationFrame(()=>{
        if(selected.isConnected)selected.scrollIntoView({block:'nearest',inline:'nearest'})
      })
    }
  }
  locations(a){
    const entries=a.folders.map(id=>({
      id,name:(id.startsWith('p-')?'项目 · ':'专题 · ')+this.name(id)
    }))
    if(!entries.length)return new Notice('未关联专题或项目')
    pick(this.app,'跳转到所在专题或项目',entries,({id})=>{
      if(!id.startsWith('p-'))return this.revealTopic(id)
      if(!this.plugin.tasks.projects.has(id))return new Notice('未找到该项目')
      return this.plugin.openProject(id)
    })
  }
  async ensureProject(id,name){if(this.db.data.folders[id]?.name!==name)await this.db.folder(name,null,id)}
  async open(a){
    if(a.missing)throw Error('未找到「'+path.basename(a.path)+'」，请先恢复原文件')
    const abs=this.db.abs(a.path)
    const st=await fs.lstat(abs)
    if(st.isSymbolicLink())throw Error('请使用实体文件')
    const file=!a.external&&this.vault.getAbstractFileByPath(a.path)
    if(file&&/\.(md|pdf|jpe?g|png|gif|webp|mp4|mp3|wav|svg)$/i.test(a.path))await this.app.workspace.getLeaf(false).openFile(file,{active:true,state:{mode:'source'}})
    else if(!a.external&&/\.md$/i.test(a.path))throw Error('文件索引中，请稍后重试')
    else if(/\.(app|command|sh|scpt|workflow|pkg|dmg|exe|js|jar|py|rb|zsh|bash|terminal|webloc|url|inetloc|desktop|action|tool)$/i.test(a.path)||(!st.isDirectory()&&(st.mode&0o111)))shell.showItemInFolder(abs)
    else {
      const err=await shell.openPath(abs)
      if(err)throw Error(err)
    }
    this.db.touch(a.id).catch(alertError)
  }
  async newNote(id=null,askName=false){
    const title=askName?await prompt(this.app,'新建笔记','未命名','创建'):'未命名'
    if(!title)return
    const a=await this.db.note(title,target(id))
    this.plugin.refreshAssets()
    for(let n=0;n<60&&!this.vault.getAbstractFileByPath(a.path);n++)await new Promise(done=>setTimeout(done,50))
    await this.open(a)
    this.app.workspace.activeEditor?.editor?.focus()
    return a
  }
  async createFolder(parent=null,id=null){
    const name=await prompt(this.app,id?'重命名专题':'新建专题',id?this.db.folderBy(id).name:'')
    if(!name)return
    await this.db.folder(name,parent,id||undefined)
    if(parent)this.expanded.add(parent)
    this.plugin.refreshAssets()
  }
  async remove(id) {
    const f=this.db.folderBy(id)
    if(!await prompt(this.app,'移除「'+f.name+'」及其中 '+this.db.list(id).length+' 个关联？实体文件将保留。',null,'移除专题',true))return
    await this.plugin.snapshot()
    await this.db.removeFolder(id)
    this.plugin.refreshAssets()
    if(this.plugin.current()?.id===id)this.plugin.assets('all')
  }
  async external(id){
    const src=await prompt(this.app,'添加外部文件或文件夹的绝对路径')
    if(src){await this.db.external(src,target(id));this.plugin.refreshAssets()}
  }
  hideDropHint(){
    clearTimeout(this.hintTimer)
    this.hint?.remove();this.hint=null
  }
  dropHint(el,text){
    const doc=el.ownerDocument
    if(this.hint?.ownerDocument!==doc){
      this.hideDropHint()
      this.hint=doc.body.createDiv('pos-a-drop-hint')
    }
    if(this.hint.textContent!==text)this.hint.textContent=text
    clearTimeout(this.hintTimer)
    this.hintTimer=setTimeout(()=>this.hideDropHint(),850)
  }
  drop(el,id){
    const to=target(id)
    const accepts=e=>Array.from(e.dataTransfer.types).some(t=>[mime,'Files',treeMime].includes(t))
    el.ondragover=e=>{
      if(!accepts(e))return
      e.preventDefault();e.stopPropagation();el.addClass('pos-a-hover')
      const folder=e.dataTransfer.types.includes(treeMime),asset=e.dataTransfer.types.includes(mime)
      const destination=id==='projects'?'选择项目':to?this.db.data.folders[to]?.name:'全部资产'
      e.dataTransfer.dropEffect=folder?'move':'copy'
      if(folder)this.dropHint(el,id==='projects'||to?.startsWith('p-')?'请将专题拖到知识树':to?'移动专题到「'+destination+'」':'移到知识树顶层')
      else if(asset)this.dropHint(el,to?'关联到「'+destination+'」 · 保留原关联':'请拖到专题或项目')
      else this.dropHint(el,destination+' · '+(e.altKey?'复制导入 · 保留原件':'移动导入 · 按住 Option (⌥) 可保留原件'))
    }
    el.ondragleave=e=>{if(!el.contains(e.relatedTarget)){el.removeClass('pos-a-hover');this.hideDropHint()}}
    el.ondrop=run(async e=>{
      if(!accepts(e))return
      e.preventDefault();e.stopPropagation();el.removeClass('pos-a-hover')
      this.hideDropHint()
      const transfer=e.dataTransfer
      const asset=transfer.getData(mime),folder=transfer.getData(treeMime)
      const paths=Array.from(transfer.files,f=>webUtils?.getPathForFile?.(f)||f.path)
      const retain=e.altKey
      if(id==='projects'){
        if(folder)throw Error('请将专题拖到知识树')
        const choices=Object.values(this.db.data.folders).filter(f=>f.id.startsWith('p-'))
        if(!choices.length)throw Error('请先创建项目')
        pick(this.app,'选择目标项目',choices,async f=>{
          if(asset)await this.db.link(asset,f.id)
          else await this.importPaths(paths,f.id,retain)
          this.plugin.refreshAssets()
        })
        return
      }
      if(asset){
        if(!to){new Notice('此处是筛选视图，请拖到专题或项目');return}
        await this.db.link(asset,to)
      }else if(folder){
        if(to?.startsWith('p-'))throw Error('请拖到知识专题')
        const f=this.db.folderBy(folder)
        await this.db.folder(f.name,to,folder)
        this.expanded.add(to)
      }else await this.importPaths(paths,to,retain)
      this.plugin.refreshAssets()
    })
  }
  async importPaths(paths,to,retain){
    if(!paths.length)throw Error('未收到可用文件路径')
    if(paths.length>1)await this.plugin.snapshot()
    let done=0,failed=0,reused=0,info,firstError
    const timer=setTimeout(()=>{info=new Notice('正在导入 · '+done+' / '+paths.length,0)},500)
    try{
      for(const src of paths){
        try{
          const a=await this.db.importFile(src,to,retain?null:p=>shell.trashItem(p))
          if(a.reused){
            reused++
            if(paths.length===1)new Notice('复用 '+path.basename(a.path)+'，保留原文件')
          }
          if(a.warning)new Notice('请核对源文件和目标文件 · '+a.warning)
        }catch(err){failed++;firstError??=err}
        done++;info?.setMessage('正在导入 · '+done+' / '+paths.length)
      }
    }finally{clearTimeout(timer);info?.hide()}
    if(paths.length===1&&firstError)alertError(firstError)
    else if(paths.length>1)new Notice(['已处理 '+(done-failed)+' / '+done+' 份文件',reused&&('复用 '+reused+' 份，原件保留'),failed&&('失败 '+failed+' 份 · '+firstError.message)].filter(Boolean).join('\n'),failed?8500:3200)
  }
  editSummary(a){
    const original=a.summary||''
    const source=original?(a.summaryManual?'手写':'生成'):''
    return require('./actionsForms').dialog(this.app,path.basename(a.path),[
      [source?'摘要 · '+source:'摘要',original]
    ],async([text])=>{
      if(text===original)return
      await this.plugin.saveSummary(a.id,text,original)
      this.plugin.refreshAssets()
    })
  }
  // Selection belongs to the displayed list, never to the keyboard focus or another tab.
  topicSelection(id){
    const view=this.plugin.ws.getMostRecentLeaf()?.view
    const route=view?.route
    if(route?.page!=='assets'||!route.id?.startsWith('f-')||(id&&route.id!==id))return null
    const checked=view.listEl?.posChecked
    return checked?.size?[...checked]:null
  }
  renderTree(el){
    el.empty()
    const header=el.createDiv('pos-topic-header')
    icon(header,'book-open');header.createSpan({text:'知识'})
    const organize=action(header,'list-checks','整理全部知识',e=>this.plugin.organize('knowledge',this.topicSelection(),e.altKey),true)
    organize.onmouseenter=organize.onfocus=()=>{
      const ids=this.topicSelection()
      const label=ids?'整理选中的 '+ids.length+' 项知识':'整理全部知识'
      organize.title=label+' · ⌥ 重新整理'
      organize.setAttribute('aria-label',label)
    }
    organize.oncontextmenu=e=>{
      const ids=this.topicSelection()
      menu(e,[
        ids&&['list-checks','整理选中的 '+ids.length+' 项知识',()=>this.plugin.organize('knowledge',ids)],
        ['book-open','整理全部知识',()=>this.plugin.organize('knowledge',null)],
        ['rotate-cw',ids?'重新整理选中知识':'重新整理全部知识',()=>this.plugin.organize('knowledge',ids,true)]
      ])
    }
    action(header,'plus','新建专题',()=>this.createFolder(),true)
    this.drop(header,null)
    action(el,'network','知识图谱',()=>this.plugin.go('graph')).addClass('pos-graph-entry')
    const children=new Map()
    for(const f of Object.values(this.db.data.folders))if(f.id.startsWith('f-')){
      if(!children.has(f.parent))children.set(f.parent,[])
      children.get(f.parent).push(f)
    }
    const current=this.plugin.current(),active=current?.page==='assets'?current.id:null
    const tree=el.createDiv({cls:'pos-topic-items',attr:{role:'tree','aria-label':'知识专题'}})
    const visible=new Map()
    const branch=(parent,level)=>{
      const siblings=children.get(parent)||[]
      for(const [idx,{id,name}] of siblings.entries()){
        if(visible.has(id))continue
        const row=tree.createDiv({cls:'pos-topic',attr:{
          role:'treeitem','aria-level':String(level+1),'aria-label':name,
          'aria-posinset':String(idx+1),'aria-setsize':String(siblings.length)
        }})
        visible.set(id,row)
        row.tabIndex=-1;row.dataset.id=id;row.title=name
        row.style.setProperty('--depth',String(Math.min(level,6)))
        if(active===id)row.addClass('is-active')
        const hasChildren=children.has(id),open=hasChildren&&this.expanded.has(id)
        const toggle=()=>{
          if(open)this.expanded.delete(id);else this.expanded.add(id)
          this.renderTree(el)
          const next=Array.from(el.querySelectorAll('.pos-topic')).find(x=>x.dataset.id===id)
          next?.focus({preventScroll:true})
        }
        if(hasChildren){
          row.setAttribute('aria-expanded',String(open))
          action(row,open?'chevron-down':'chevron-right',open?'折叠':'展开',toggle,true).tabIndex=-1
        }else row.createSpan('pos-topic-gap')
        icon(row,open?'folder-open':'folder')
        row.createSpan({text:name,cls:'pos-a-text'})
        row.onclick=run(()=>this.plugin.assets(id))
        row.draggable=true;row.ondragstart=e=>{e.dataTransfer.setData(treeMime,id);e.dataTransfer.effectAllowed='move'}
        this.drop(row,id)
        const context=e=>{
          const ids=this.topicSelection(id)
          menu(e,[
            ['list-checks',ids?'整理选中的 '+ids.length+' 项知识':'整理此专题',()=>this.plugin.organize('knowledge',ids||this.db.list(id).map(a=>a.id),e.altKey)],
            ['file-plus','新建笔记',()=>this.newNote(id,true)],
            ['folder-plus','新建子专题',()=>this.createFolder(id)],
            ['link','关联已有资产',()=>this.addExisting(id)],
            ['external-link','添加外部入口',()=>this.external(id)],
            'divider',
            ['pencil','重命名',()=>this.createFolder(parent,id)],
            ['folder-minus','移除专题',()=>this.remove(id)]])
        }
        row.oncontextmenu=context
        row.onkeydown=e=>moveFocus(e,row,'.pos-topic',row.onclick,context,{
          ArrowRight:()=>{if(hasChildren)open?row.nextElementSibling?.focus():toggle()},
          ArrowLeft:()=>open?toggle():visible.get(parent)?.focus(),
          F2:run(()=>this.createFolder(parent,id))
        })
        row.onfocus=()=>{
          const prev=tree.querySelector('.pos-topic[tabindex="0"]')
          if(prev)prev.tabIndex=-1
          row.tabIndex=0
        }
        const more=action(row,'ellipsis','专题操作',context,true)
        more.tabIndex=-1;more.addClass('pos-topic-more')
        if(open)branch(id,level+1)
      }
    }
    branch(null,0)
    const entry=visible.get(active)||visible.values().next().value
    if(entry)entry.tabIndex=0
    else action(el,'folder-plus','新建首个专题',()=>this.createFolder()).addClass('pos-topic-start')
  }
  addExisting(id){
    const available=this.db.list('all').filter(a=>!a.folders.includes(id))
    if(!available.length)return new Notice('暂无其他资产可关联，可从 Finder 拖入文件')
    pick(this.app,'选择资产',available.map(a=>({id:a.id,name:path.basename(a.path)+(a.missing?' · 已缺失':'')})),async a=>{await this.db.link(a.id,id);this.plugin.refreshAssets()})
  }
  attach(a,from=null){
    const folders=Object.values(this.db.data.folders).filter(f=>!a.folders.includes(f.id))
    if(!folders.length)return new Notice('暂无其他专题或项目可选')
    pick(this.app,from?'移动关联到…':'选择项目或专题',folders.map(f=>({id:f.id,name:(f.id.startsWith('p-')?'项目 · ':'专题 · ')+this.name(f.id)})),async f=>{
      await this.db.link(a.id,f.id,from);this.plugin.refreshAssets()
    })
  }
  async rename(a){
    const name=await prompt(this.app,'重命名文件',path.basename(a.path))
    if(!name||name===path.basename(a.path))return
    if(/[\\/:\x00-\x1f]/.test(name)||name.startsWith('.')||path.extname(name)!==path.extname(a.path))throw Error('请保留原扩展名，名称不能包含路径分隔符')
    await this.db.rename(a.id,path.dirname(a.path)+'/'+name,(old,dst)=>this.app.fileManager.renameFile(this.vault.getAbstractFileByPath(old),dst))
    this.plugin.refreshAssets()
  }
  async trash(a){
    const src=a.path,abs=this.db.abs(src),id=a.id
    const before=await fs.lstat(abs)
    if(a.external||!before.isFile())throw Error('只允许回收本库内的实体文件')
    if(!await prompt(this.app,'将真实文件「'+path.basename(src)+'」移到废纸篓？'+a.folders.length+' 个关联会显示缺失。',null,'移至废纸篓',true))return
    await this.plugin.snapshot()
    await this.db.checkRoots()
    await this.db.checkRev()
    const real=await fs.realpath(abs),managed=await fs.realpath(this.db.abs('全部资产'))
    const current=await fs.lstat(abs)
    if(!real.startsWith(managed+'/')||this.db.asset(id).path!==src||before.dev!==current.dev||before.ino!==current.ino||before.ctimeMs!==current.ctimeMs)throw Error('文件或路径已变化，请重新确认')
    await shell.trashItem(abs)
    await this.db.log('回收实体',{id,path:src})
    await this.db.reconcile([],[src])
    this.plugin.refreshAssets()
  }
  renderList(el,id,compact=false){
    el.empty();el.addClass('pos-a-list');el.toggleClass('is-compact',compact)
    const to=target(id)
    if(to&&!Object.hasOwn(this.db.data.folders,to)){
      el.ondrop=el.ondragover=el.ondragleave=null
      el.removeClass('pos-a-hover')
      el.createDiv({cls:'pos-a-empty',text:'此目录已移除，原文件仍保留在全部资产。'})
      action(el,'database','查看全部资产',()=>this.plugin.assets('all'))
      return
    }
    this.drop(el,id)
    if(!this.settings.has(id))this.settings.set(id,{sort:id==='recent'?'最近使用':compact?'修改时间':'名称',type:'全部类型',page:0})
    const state=this.settings.get(id)
    const mode=to?.startsWith('f-')?'knowledge':'assets'
    const checked=(el.posChecked??=new Set())
    if(el.posListId!==id){el.posListId=id;checked.clear();el.posAnchor=null}
    const refresh=()=>this.renderList(el,id,compact)
    const choose=(field,value)=>{
      state[field]=value;state.page=0;state.selected=null
      if(field==='type')checked.clear()
      el.posAnchor=null
      if(field==='sort')state.reverse=false
      refresh()
    }
    const bar=el.createDiv('pos-a-tools')
    if(!compact){
      const descending=(state.sort!=='名称')!==!!state.reverse
      const sort=action(bar,descending?'arrow-down':'arrow-up',state.sort,e=>menu(e,[
        ...['名称','修改时间','最近使用','大小'].map(n=>[n===state.sort?'check':'',n,()=>choose('sort',n)]),
        'divider',
        [descending?'arrow-up':'arrow-down',descending?'改为升序':'改为降序',()=>choose('reverse',!state.reverse)]
      ]))
      sort.setAttribute('aria-label','按'+state.sort+(descending?'降序':'升序')+'排列')
      const filter=action(bar,'list-filter',state.type,e=>menu(e,['全部类型','知识','文档','资料','外部'].map(n=>[n===state.type?'check':'',n,()=>choose('type',n)])))
      filter.toggleClass('is-filtered',state.type!=='全部类型')
    }
    bar.createDiv('pos-a-spacer')
    if(to)action(bar,'link','关联已有',()=>this.addExisting(to))
    const create=action(bar,'plus','新建笔记',()=>this.newNote(id,true))
    if(!compact)create.addClass('is-primary')
    if(!compact)action(bar,'ellipsis','新建专题或添加外部入口',e=>menu(e,[['folder-plus','新建专题',()=>this.createFolder(to?.startsWith('p-')?null:to)],['external-link','添加外部入口',()=>this.external(id)]]),true)
    const type=a=>a.external?'外部':a.kind||(/\.md$/i.test(a.path)?'文档':'资料')
    const order=({'最近使用':'opened','修改时间':'mtime','大小':'size'})[state.sort]
    const compare=new Intl.Collator('zh-CN',{numeric:true}).compare
    // Retain only the latest ordered result, avoiding a per-topic cache of all members.
    const key=JSON.stringify([id,state.type,state.sort,state.reverse,this.db.rev?.ino,this.db.rev?.mtimeMs])
    if(this.lastList?.key!==key){
      const ordered=this.db.list(id).filter(a=>state.type==='全部类型'||state.type===type(a))
      if(order)ordered.sort((a,b)=>(b[order]||0)-(a[order]||0))
      else {
        const names=new Map(ordered.map(a=>[a,path.basename(a.path)]))
        ordered.sort((a,b)=>compare(names.get(a),names.get(b)))
      }
      if(state.reverse)ordered.reverse()
      const shared=new Map()
      if(to?.startsWith('f-')){
        for(const asset of ordered){
          for(const ref of asset.folders){
            if(ref.startsWith('p-')&&this.plugin.tasks.projects.has(ref))shared.set(ref,(shared.get(ref)||0)+1)
          }
        }
      }
      this.lastList={key,ordered,shared}
    }
    const {ordered:list,shared}=this.lastList
    if(shared.size){
      const related=action(bar,'layers','关联项目',e=>menu(e,Array.from(shared,([ref,count])=>[
        'layers',this.name(ref)+' · '+count+' 份共享文件',()=>this.plugin.openProject(ref)
      ])))
      bar.insertBefore(related,bar.querySelector('.pos-a-spacer'))
    }
    const max=compact?8:50, pages=Math.ceil(list.length/max)
    state.page=Math.max(0,Math.min(state.page,pages-1))
    if(checked.size){
      const remaining=new Set(list.map(a=>a.id))
      for(const aid of checked)if(!remaining.has(aid))checked.delete(aid)
    }
    if(!list.length){
      const blank=el.createDiv('pos-a-empty')
      if(state.type!=='全部类型'){
        blank.createSpan({text:'没有匹配的'+state.type+'文件'})
        action(blank,'x','清除筛选',()=>choose('type','全部类型'))
      }else if(id==='recent'||id==='loose'){
        blank.createSpan({text:id==='recent'?'暂无最近打开的文件':'暂无未分类文件'})
        action(blank,'database','查看全部资产',()=>this.plugin.assets('all'))
      }else{
        icon(blank,'folder-input')
        blank.createSpan({text:compact?'拖入项目资料，或关联已有文件':'从 Finder 拖入文件，按住 Option (⌥) 可保留原件'})
      }
      return
    }
    const goPage=step=>{
      const next=state.page+step
      if(next<0||next>=pages)return
      state.page=next;state.selected=null;refresh()
      const first=el.querySelector('.pos-a-row')
      first?.focus({preventScroll:true})
      if(!compact)el.scrollIntoView({block:'start'})
      else first?.scrollIntoView({block:'nearest'})
    }
    const visible=list.slice(state.page*max,(state.page+1)*max)
    const rows=new Map()
    let clear,organize
    const scope=()=>checked.size?[...checked]:list.map(a=>a.id)
    const count=()=>{
      const outside=checked.size-visible.filter(a=>checked.has(a.id)).length
      return checked.size+' 项'+(outside?'（含其他页 '+outside+' 项）':'')
    }
    const sync=()=>{
      if(compact)return
      const selection='已选 '+count()
      clear.hidden=!checked.size
      clear.lastElementChild.setText(selection)
      clear.setAttribute('aria-label',selection+'，清空选择')
      const label='整理'+(checked.size?'选中的 '+count():(state.type==='全部类型'?this.name(id):'筛选结果')+' · '+list.length+' 项')
      organize.title=label+' · ⌥ 重新整理'
      organize.setAttribute('aria-label',label)
      for(const [aid,{row,mark,glyph}] of rows){
        const on=checked.has(aid)
        row.toggleClass('is-checked',on)
        mark.setAttribute('aria-checked',String(on))
        setIcon(mark,on?'square-check':glyph)
      }
    }
    const reset=()=>{checked.clear();el.posAnchor=null;sync()}
    const toggle=(a,range=false)=>{
      const start=range&&el.posAnchor?list.findIndex(v=>v.id===el.posAnchor):-1
      if(start>=0){
        const end=list.indexOf(a)
        for(let i=Math.min(start,end);i<=Math.max(start,end);i++)checked.add(list[i].id)
      }else{
        if(checked.has(a.id))checked.delete(a.id)
        else checked.add(a.id)
        el.posAnchor=a.id
      }
      sync()
    }
    if(!compact){
      const spacer=bar.querySelector('.pos-a-spacer')
      clear=action(bar,'x','清空选择',reset)
      clear.title='清空选择';clear.addClass('pos-a-clear')
      bar.insertBefore(clear,spacer)
      const summary=action(bar,'align-left',state.summaries?'隐藏摘要':'显示摘要',()=>{
        state.summaries=!state.summaries;refresh()
        el.querySelector('.pos-a-summaries')?.focus({preventScroll:true})
      },true)
      summary.addClass('pos-a-summaries')
      summary.setAttribute('aria-pressed',String(!!state.summaries))
      summary.toggleClass('is-filtered',!!state.summaries)
      organize=action(bar,'list-checks','整理',e=>this.plugin.organize(mode,scope(),e.altKey),true)
      organize.oncontextmenu=e=>{
        const ids=scope()
        menu(e,[['rotate-cw','重新整理 '+(checked.size?count():ids.length+' 项'),()=>this.plugin.organize(mode,ids,true)]])
      }
      bar.insertBefore(summary,spacer.nextSibling)
      bar.insertBefore(organize,summary.nextSibling)
    }
    const active=visible.find(a=>a.id===state.selected)||visible[0]
    let tabStop
    function select(row,a){
      if(row===tabStop)return
      if(tabStop){
        tabStop.tabIndex=-1
        tabStop.querySelectorAll('button').forEach(b=>b.tabIndex=-1)
      }
      tabStop=row;state.selected=a.id
      row.tabIndex=0
      row.querySelectorAll('button').forEach(b=>b.tabIndex=0)
    }
    for(const a of visible){
      const row=el.createDiv('pos-a-row')
      const name=path.basename(a.path)
      const time=state.sort==='最近使用'?a.opened:a.mtime
      const detail=state.sort==='大小'?fileSize(a.size):time?new Date(time).toLocaleDateString('zh-CN'):'—'
      row.title=(a.summary?a.summary+'\n':'')+a.path+' · '+fileSize(a.size)
      row.tabIndex=-1
      row.setAttribute('aria-label',name+'，'+(a.missing?'文件缺失':type(a)))
      row.setAttribute('aria-keyshortcuts','Enter Shift+F10')
      const glyph=assetIcon(a),mark=icon(row,glyph)
      mark.addClass('pos-a-icon')
      if(!compact){
        rows.set(a.id,{row,mark,glyph})
        mark.title='选择 · ⇧ 连选'
        mark.setAttribute('role','checkbox')
        mark.setAttribute('aria-label','选择 '+name)
        mark.onclick=e=>{e.stopPropagation();row.focus();toggle(a,e.shiftKey)}
        mark.ondblclick=e=>e.stopPropagation()
        row.setAttribute('aria-keyshortcuts','Enter Shift+F10 Shift+Space Escape')
      }
      const text=row.createSpan({text:name,cls:'pos-a-text'})
      if(!compact&&state.summaries&&a.summary)text.createSpan({text:a.summary,cls:'pos-a-summary'})
      if(a.folders.length){
        const link=action(row,'link',String(a.folders.length),()=>this.locations(a))
        link.addClass('pos-a-relations')
        link.setAttribute('aria-label','所在专题和项目 · '+a.folders.length)
        link.ondblclick=e=>e.stopPropagation()
      }
      if(!compact||a.missing)row.createSpan({text:a.missing?'已缺失':type(a),cls:a.missing?'pos-a-meta is-missing':'pos-a-meta'})
      if(!compact)row.createSpan({text:detail,cls:'pos-a-date',attr:{title:state.sort==='大小'?'文件大小':state.sort==='最近使用'?'最近使用':'修改时间'}})
      const open=run(()=>this.open(a))
      if(compact)row.onclick=open
      else {
        row.onclick=e=>{
          row.focus()
          if(e.metaKey||e.ctrlKey||e.shiftKey)toggle(a,e.shiftKey)
          else el.posAnchor=a.id
        }
        row.ondblclick=e=>{if(!e.metaKey&&!e.ctrlKey&&!e.shiftKey)open()}
      }
      row.draggable=true;row.ondragstart=e=>{e.dataTransfer.setData(mime,a.id);e.dataTransfer.effectAllowed='copy'}
      const context=e=>{
        const ids=checked.has(a.id)?[...checked]:[a.id]
        menu(e,[
          !a.missing&&['file','打开',open],['folder','在 Finder 中显示',()=>shell.showItemInFolder(a.missing?path.dirname(this.db.abs(a.path)):this.db.abs(a.path))],
          'divider',
          !compact&&['list-checks',ids.length>1?'整理选中的 '+count():'整理此文件',()=>this.plugin.organize(mode,ids,e.altKey)],
          ['align-left',a.summary?'编辑摘要':'添加摘要',()=>this.editSummary(a)],
          a.folders.length>0&&['network','查看所在专题和项目',()=>this.locations(a)],
          ['link','关联到项目或专题',()=>this.attach(a)],
          to&&a.folders.includes(to)&&['move','移动关联',()=>this.attach(a,to)],
          to&&a.folders.includes(to)&&['unlink','从此处解除关联',async()=>{await this.db.unlink(a.id,to);this.plugin.refreshAssets()}],
          !a.external&&/\.md$/i.test(a.path)&&['book-open',type(a)==='知识'?'改为文档':'标为知识',async()=>{await this.db.classify(a.id,type(a)==='知识'?'文档':'知识');this.plugin.refreshAssets()}],
          !a.external&&!a.missing&&['pencil','重命名',()=>this.rename(a)],
          !a.external&&!a.missing&&'divider',
          !a.external&&!a.missing&&['trash-2','移至废纸篓',()=>this.trash(a),'danger']
        ])
      }
      row.oncontextmenu=context
      action(row,'ellipsis','文件操作',context,true).ondblclick=e=>e.stopPropagation()
      row.onkeydown=e=>moveFocus(e,row,'.pos-a-row',open,context,{
        ' ':!compact&&e.shiftKey?()=>toggle(a):open,
        Escape:checked.size?reset:undefined,
        PageDown:()=>goPage(1),PageUp:()=>goPage(-1),
        F2:!a.external&&!a.missing&&run(()=>this.rename(a))
      })
      row.addEventListener('focusin',()=>select(row,a))
      if(a===active)select(row,a)
      else row.querySelectorAll('button').forEach(b=>b.tabIndex=-1)
    }
    sync()
    if(pages>1){
      const footer=el.createDiv('pos-a-tools pos-a-pages')
      if(state.page)action(footer,'chevron-left','上一页',()=>goPage(-1))
      footer.createSpan({text:(state.page+1)+' / '+pages})
      if(state.page<pages-1)action(footer,'chevron-right','下一页',()=>goPage(1))
    }
  }
}
module.exports=Assets
