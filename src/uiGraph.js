'use strict'
const {getAllTags,Notice,setIcon}=require('obsidian')
const {build,layout}=require('./assetGraph')
const types={topic:'专题',note:'笔记',file:'文件',tag:'标签'}
const icons={topic:'folder',note:'file-text',file:'paperclip',tag:'hash'}
const svg=(el,name,attrs={})=>{
 const x=el.ownerDocument.createElementNS('http://www.w3.org/2000/svg',name)
 for(const [k,v] of Object.entries(attrs))x.setAttribute(k,v)
 el.appendChild(x);return x
}
function btn(el,icon,label,fn,cls=''){
 const x=el.createEl('button',{cls:'pos-b '+cls,attr:{'aria-label':label,title:label}})
 if(icon)setIcon(x.createSpan('pos-icon'),icon)
 if(!cls.includes('kg-tool'))x.createSpan({text:label})
 x.onclick=async()=>{try{await fn()}catch(e){new Notice(e.message)}}
 return x
}
function render(v){
 const {p,md,wrap}=v,store=p.store,cache=p.app.metadataCache
 const st=v.graphState??={query:'',tags:true,related:false,scope:'',id:null,local:false}
 const tools=v.title('知识图谱','正在整理关联…'),subtitle=v.head.querySelector('.pos-subtitle')
 btn(tools,'folder-plus','新建专题',()=>store.createFolder())
 const toolbar=wrap.createDiv('kg-toolbar')
 const search=toolbar.createEl('input',{type:'search',placeholder:'搜索专题、文件、标题或标签',attr:{'aria-label':'搜索知识图谱'}})
 search.value=st.query
 const scope=toolbar.createEl('select',{attr:{'aria-label':'选择专题'}})
 const tagBtn=btn(toolbar,'hash','标签',()=>{st.tags=!st.tags;refresh()})
 const relatedBtn=btn(toolbar,'paperclip','显示直接关联的普通资产',()=>{st.related=!st.related;refresh()},'kg-tool')
 btn(toolbar,'scan','适应画布',()=>fit(),'kg-tool')
 const grid=wrap.createDiv('kg-grid'),stage=grid.createDiv('kg-stage')
 const canvas=svg(stage,'svg',{class:'kg-canvas',role:'group','aria-label':'关联网络，拖动画布平移，滚轮缩放'})
 const markerId='kg-'+Math.random().toString(36).slice(2)
 const marker=svg(svg(canvas,'defs'),'marker',{id:markerId,viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:7,markerHeight:7,orient:'auto',markerUnits:'userSpaceOnUse'})
 svg(marker,'path',{d:'M0 0 L10 5 L0 10 Z',fill:'var(--pos-dim)'})
 const world=svg(canvas,'g')
 const legend=stage.createDiv('kg-legend')
 const zoomBar=stage.createDiv('kg-zoom')
 btn(zoomBar,'minus','缩小',()=>zoom(.8),'kg-tool')
 btn(zoomBar,'plus','放大',()=>zoom(1.25),'kg-tool')
 const details=grid.createDiv('kg-details')
 const empty=stage.createDiv('kg-empty')
 let signature,graph,visible,shown,lines,selected,scale=1,tx=0,ty=0,drag,timer,stamp,readId=0
 function transform(){world.setAttribute('transform','translate('+tx+' '+ty+') scale('+scale+')')}
 function fit(){
   if(!shown?.length)return
   const xs=shown.map(n=>n.x),ys=shown.map(n=>n.y)
   const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)-x,h=Math.max(...ys)-y
   scale=Math.min(1.35,stage.clientWidth/(w+174),(stage.clientHeight-60)/(h+106))
   tx=stage.clientWidth/2-(x+w/2)*scale;ty=stage.clientHeight/2-16-(y+h/2)*scale
   transform()
 }
 function zoom(f,x=stage.clientWidth/2,y=stage.clientHeight/2){
   const next=Math.min(3.5,Math.max(.09,scale*f))
   tx=x-(x-tx)*next/scale;ty=y-(y-ty)*next/scale;scale=next;transform()
 }
 function paint(){
   for(const n of shown)n.el.setAttribute('transform','translate('+n.x+' '+n.y+')')
   for(const [a,b,line] of lines){
     const offset=line.hasAttribute('marker-end')?(b.radius+3)/Math.max(1,Math.hypot(b.x-a.x,b.y-a.y)):0
     for(const [k,x] of Object.entries({x1:a.x,y1:a.y,x2:b.x+(a.x-b.x)*offset,y2:b.y+(a.y-b.y)*offset}))line.setAttribute(k,x)
   }
 }
 function highlight(id){
   const near=graph.nodes.get(id)?.near
   for(const n of shown){
     n.el.classList.toggle('active',n.id===id)
     n.el.classList.toggle('dim',!!id&&n.id!==id&&!near?.has(n.id))
   }
   for(const [a,b,l] of lines){
     const active=a.id===id||b.id===id
     l.classList.toggle('active',active);l.classList.toggle('dim',!!id&&!active)
   }
 }
 function select(id){
   st.id=id;st.local=false
   if(id&&!visible.has(id)){st.scope='';scope.value=''}
   if(st.query){st.query='';search.value=''}
   draw()
   if(id&&selected?.el){
     const x=selected.x*scale+tx,y=selected.y*scale+ty
     if(x<55||y<35||x>stage.clientWidth-55||y>stage.clientHeight-65){
       tx=stage.clientWidth/2-selected.x*scale;ty=stage.clientHeight/2-selected.y*scale;transform()
     }
   }
 }
 function open(n){
   if(n.type==='topic')return store.revealTopic(n.id)
   if(n.asset)return store.open(n.asset)
   select(n.id);st.local=true;draw()
 }
 function item(n,hint){
   const b=btn(details,icons[n.type],n.label,()=>select(n.id),'kg-item')
   b.title=n.asset?.path||n.label
   if(hint)b.createEl('small',{text:hint})
 }
 function panel(matches){
   details.empty();details.scrollTop=0
   const token=++readId
   if(!selected){
     details.createEl('h3',{text:st.query?'搜索结果 · '+matches.length:st.scope?'专题内容':'知识专题'})
     const list=st.query||st.scope?matches:matches.filter(n=>n.type==='topic')
     if(!st.query&&!st.scope)details.createEl('p',{text:matches.some(n=>n.asset)?'点选节点查看关联，双击打开原文。':'点选专题，新建笔记或关联已有文件。'})
     for(const n of list.slice(0,80))item(n,n.type==='topic'?String(n.near.size):types[n.type])
     if(list.length>80)details.createEl('p',{text:'显示前 80 项，请缩小搜索范围。'})
     if(!list.length)details.createEl('p',{text:matches.length?'可直接点选左侧节点。':'暂无匹配内容'})
     if(!st.query&&!st.scope)details.createEl('p',{cls:'kg-tip',text:'在笔记里用 [[笔记名]] 引用其他文件，用 #标签 串联相同主题。'})
     return
   }
   const n=selected
   btn(details,'arrow-left','返回概览',()=>select(null),'kg-back')
   details.createEl('small',{text:(n.ordinary?'关联资产':types[n.type])+(n.asset?.missing?' · 文件缺失':n.asset?.external?' · 外部入口':'')})
   details.createEl('h3',{text:n.label})
   const actions=details.createDiv('kg-actions')
   if(n.type!=='tag')btn(actions,'arrow-up-right',n.type==='topic'?'打开专题':'打开原文',()=>open(n),'secondary')
   if(n.near.size)btn(actions,'focus',st.local?'显示全图':'只看相邻',()=>{st.local=!st.local;draw()})
   if(n.type==='topic'){
     store.drop(actions,n.id)
     btn(actions,'file-plus','新建笔记',()=>store.newNote(n.id,true))
     btn(actions,'link','关联已有',()=>store.addExisting(n.id))
   }else if(n.asset){
     btn(actions,'link','添加关联',()=>store.attach(n.asset))
     const box=details.createDiv('kg-excerpt')
     const summary=n.asset.summary?.trim()
     if(summary)box.setText(summary)
     else if(n.type==='note'&&!n.asset.missing){
       const file=p.app.vault.getAbstractFileByPath(n.asset.path)
       if(file&&file.stat.size<2e6)p.app.vault.cachedRead(file).then(text=>{
         if(token===readId&&box.isConnected)box.setText(text.slice(0,5000).replace(/^---\r?\n[\s\S]*?\n---(?:\r?\n|$)/,'').replace(/^#+\s*/gm,'').trim().slice(0,220))
       }).catch(()=>{})
     }
     for(const h of (n.headings||[]).slice(0,5))btn(details,'heading',h,()=>p.ws.openLinkText(n.asset.path+'#'+h,n.asset.path,false),'kg-item')
   }
   details.createDiv({cls:'kg-count',text:'直接关联 · '+n.near.size})
   for(const [id,es] of n.near){
     const e=es[0],out=e.from===n.id
     const text=e.kind==='引用'?(es.length>1?'互引':out?'引用':'被引用'):e.kind==='层级'?(out?'下级':'上级'):e.kind==='归属'?(out?'内容':'所属'):e.kind
     item(graph.nodes.get(id),text)
   }
 }
 function draw(){
   const all=[...graph.nodes.values()]
   visible=new Set()
   if(st.scope){
     const stack=[st.scope]
     while(stack.length){
       const id=stack.pop()
       if(visible.has(id))continue
       visible.add(id)
       for(const [other,es] of graph.nodes.get(id).near)if(graph.nodes.get(other).ordinary||es.some(e=>e.from===id&&['层级','归属','标签'].includes(e.kind)))stack.push(other)
     }
   }else for(const n of all)visible.add(n.id)
   selected=graph.nodes.get(st.id)
   if(!selected||!visible.has(selected.id)){st.id=null;selected=null;st.local=false}
   const q=st.query.trim().toLowerCase()
   const matches=all.filter(n=>visible.has(n.id)&&(!q||[n.label,...(n.headings||[]),...(n.tags||[])].some(t=>t.toLowerCase().includes(q))))
   const ids=new Set()
   const seeds=selected?[selected]:matches
   for(const n of seeds)ids.add(n.id)
   if(selected||q)for(const n of seeds)for(const id of n.near.keys())if(visible.has(id))ids.add(id)
   if(!q&&!st.local)for(const id of visible)ids.add(id)
   const rows=[...ids].slice(0,160).map(id=>graph.nodes.get(id))
   const key=JSON.stringify([rows.map(n=>n.id).sort(),st.scope,st.local])
   if(key!==stamp){
     stamp=key;drag=null;world.replaceChildren()
     shown=rows
     lines=layout(shown,graph.edges).map(([a,b])=>[a,b,svg(world,'line',{class:'kg-edge '+(a.type==='tag'||b.type==='tag'?'tag':'')})])
     for(const [a,b,line] of lines){
       const refs=a.near.get(b.id)
       if(refs.some(e=>e.kind==='引用'))line.setAttribute('marker-end','url(#'+markerId+')')
     }
     for(const n of shown){
       const el=n.el=svg(world,'g',{class:'kg-node '+n.type,tabindex:0,role:'button','aria-label':n.label,'data-id':n.id})
       svg(el,'title').textContent=n.label
       const r=n.radius=(n.type==='topic'?10:n.type==='tag'?4:6)+Math.min(5,Math.sqrt(n.near.size))
       svg(el,'circle',{r:r+7,class:'halo'});svg(el,'circle',{r,class:'dot'})
       const t=svg(el,'text',{y:r+18,'text-anchor':'middle'})
       const chars=Array.from(n.label)
       t.textContent=chars.length>12?chars.slice(0,11).join('')+'…':n.label
       el.onmouseenter=()=>{if(!drag)highlight(n.id)}
       el.onmouseleave=()=>{if(!drag)highlight(st.id)}
       el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(n.id)}}
       el.ondblclick=()=>Promise.resolve().then(()=>open(n)).catch(e=>new Notice(e.message))
     }
     paint();fit()
   }
   empty.hidden=!!rows.length
   empty.setText(q?'未找到匹配项':'还没有知识内容，先新建一个专题')
   subtitle.setText((ids.size>160?'显示 160 / '+ids.size:ids.size)+' 个节点 · '+lines.length+' 条连线'+(ids.size>160?' · 搜索可定位更多':''))
   legend.empty()
   for(const [type,label] of Object.entries(types))if(shown.some(n=>n.type===type))legend.createSpan({cls:type,text:label})
   panel(matches);highlight(st.id)
 }
 function refresh(){
   if(v.md!==md||p.closed)return
   const next=build(store.db.data,{resolvedLinks:cache.resolvedLinks,getCache:path=>cache.getCache(path),tags:getAllTags},st.tags,st.related)
   const version=JSON.stringify([st.tags,st.related,[...next.nodes.values()].map(n=>[n.id,n.label,n.type,n.asset?.path,n.asset?.missing,n.asset?.mtime,n.asset?.summary,n.ordinary,n.tags,n.headings]),next.edges])
   if(signature===version)return
   signature=version;graph=next;stamp=null
   scope.empty();scope.createEl('option',{text:'全部专题',value:''})
   for(const n of graph.nodes.values())if(n.type==='topic')scope.createEl('option',{text:store.name(n.id),value:n.id})
   if(!graph.nodes.has(st.scope))st.scope=''
   scope.value=st.scope
   relatedBtn.toggleClass('selected',!!st.related);relatedBtn.setAttribute('aria-pressed',String(!!st.related))
   tagBtn.toggleClass('selected',st.tags);tagBtn.setAttribute('aria-pressed',String(st.tags))
   draw()
 }
 scope.onchange=()=>{st.scope=scope.value;st.query=search.value='';select(null)}
 search.oninput=()=>{st.query=search.value;st.id=null;st.local=false;draw()}
 search.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)details.querySelector('.kg-item')?.click()}
 canvas.onwheel=e=>{e.preventDefault();const r=canvas.getBoundingClientRect();zoom(Math.exp(-Math.max(-150,Math.min(150,e.deltaY))*.003),e.clientX-r.left,e.clientY-r.top)}
 canvas.onpointerdown=e=>{
   if(e.button!==0)return
   const node=e.target.closest('.kg-node')
   drag={x:e.clientX,y:e.clientY,n:graph.nodes.get(node?.dataset.id),id:e.pointerId}
   ;(node||canvas).setPointerCapture(e.pointerId)
 }
 canvas.onpointermove=e=>{
   if(!drag||drag.id!==e.pointerId)return
   const dx=e.clientX-drag.x,dy=e.clientY-drag.y
   if(!drag.moved&&Math.hypot(dx,dy)<4)return
   drag.moved=true;drag.x=e.clientX;drag.y=e.clientY
   if(drag.n){drag.n.x+=dx/scale;drag.n.y+=dy/scale;paint()}
   else{tx+=dx;ty+=dy;transform()}
 }
 canvas.onpointerup=e=>{
   if(!drag||drag.id!==e.pointerId)return
   const d=drag;drag=null
   if(!d.moved)select(d.n?.id||null)
 }
 canvas.onpointercancel=()=>{drag=null}
 const observer=new ResizeObserver(fit);observer.observe(stage)
 const schedule=()=>{clearTimeout(timer);timer=setTimeout(refresh,230)}
 md.register(()=>{clearTimeout(timer);observer.disconnect()})
 md.registerEvent(cache.on('resolved',schedule))
 md.registerEvent(cache.on('changed',f=>{if(f.path.startsWith('全部资产/'))schedule()}))
 v.refreshGraph=schedule
 refresh()
}
module.exports={render}
