'use strict'
const {Modal,Notice}=require('obsidian'),path=require('path')
const {apply,maintain,version}=require('./assetOrganize')
const {plan,known,describe}=require('./assetPlan')
async function verify(p,id){
 const {stdout}=await require('util').promisify(require('child_process').execFile)('/usr/bin/python3',[p.backupPath(),'verify',id])
 const x=JSON.parse(stdout)
 if(!x.verified||x.id!==id)throw Error('快照校验失败')
}
function topics(db){
 return Object.values(db.data.folders).filter(f=>f.id.startsWith('f-')).map(f=>{
   const names=[f.name]
   for(let j=f.parent;j&&names.length<24;j=db.folderBy(j).parent)names.unshift(db.folderBy(j).name)
   return {id:f.id,name:names.join(' / ')}
 })
}
function preview(a,patch,folders){
 const b={...a,...patch,path:patch.name||a.path,folders:a.folders.filter(f=>!patch.removeTopics?.includes(f)).concat(patch.topics||[])}
 return describe(a,b,folders)+(patch.newTopic?' · 新建并加入 '+patch.newTopic:'')
}
async function commit(p,{id,expected,patch},messages){
 const db=p.store.db,a=db.asset(id),before={...a,folders:[...a.folders]}
 if(version(a)!==expected)throw Error('文件或归属已变化，请重新整理')
 if(patch.newTopic){
   const name=patch.newTopic
   let f=Object.values(db.data.folders).find(f=>f.id.startsWith('f-')&&!f.parent&&f.name===name)?.id
   if(!f){f=await db.folder(name);messages.push('已新建专题 · '+name)}
   patch={...patch,topics:[...new Set([...(patch.topics||[]),f])],knowledge:true}
 }
 const b=await apply(p,id,patch,expected)
 messages.push(describe(before,b,db.data.folders))
 return b
}
async function codex(p,mode,id,expected,json){
 const db=p.store.db,a=db.asset(id),messages=[]
 if(a.external||a.missing)throw Error('请先迁入或修复文件')
 const r=json
 if(r.newTopic)throw Error('请先单独确认创建专题，再用专题 ID 关联')
 const {patch}=plan(a,r,db.data.folders,mode)
 if(a.summaryManual&&patch.summary)throw Error('请在文件详情确认修改手写摘要')
 const b=await commit(p,{id,expected,patch},messages)
 return {id,path:b.path,messages}
}
function choices(m,title,items,accept,skip){
 const el=m.contentEl
 el.empty();m.setTitle(title)
 const list=el.createDiv('pos-org-list'),checks=[]
 for(const item of items){
   const label=list.createEl('label')
   const c=label.createEl('input',{type:'checkbox'})
   label.createSpan({text:item.text});checks.push(c)
 }
 const row=el.createDiv('modal-button-container')
 row.createEl('button',{text:'跳过'}).onclick=skip
 const yes=row.createEl('button',{text:accept.label,cls:'mod-cta'})
 yes.disabled=true
 list.onchange=()=>yes.disabled=!checks.some(c=>c.checked)
 yes.onclick=()=>accept.run(items.filter((_,i)=>checks[i].checked))
}
function report(m,state){
 const el=m.contentEl
 el.empty();m.setTitle(state.title)
 for(const line of state.errors)el.createDiv({cls:'pos-org-error',text:line})
 const list=el.createDiv('pos-org-list')
 for(const line of state.messages)list.createDiv({text:line})
 if(state.extra.length||state.snapshot){
   const d=el.createEl('details')
   d.createEl('summary',{text:state.extra.length?'明细 · '+state.extra.length+' 项':'快照'})
   for(const line of state.extra)d.createDiv({text:line})
   if(state.snapshot)d.createEl('small',{text:'快照 '+state.snapshot})
 }
 el.createDiv('modal-button-container').createEl('button',{text:'完成',cls:'mod-cta'}).onclick=()=>m.close()
}
async function run(p,mode,ids,force){
 if(p.busy||!p.ready)return new Notice('请等待当前操作完成')
 if(!['assets','knowledge'].includes(mode))return
 const db=p.store.db,assets=db.data.assets
 let scope=Array.from(new Set(ids??Object.keys(assets))).filter(id=>Object.hasOwn(assets,id)&&(mode==='assets'||known(assets[id])))
 if(!scope.length)return new Notice(mode==='assets'?'没有可整理的资产':'没有可整理的知识')
 const title=mode==='assets'?'整理资产':'整理知识'
 const m=new Modal(p.app),el=m.contentEl,ctrl=new AbortController(),signal=ctrl.signal
 const state={title,messages:[],extra:[],errors:[]},pending=[],allowLarge=new Set()
 const {messages,extra,errors}=state
 let waiting,closed=false,count=0,skipped=0
 function stop(){ctrl.abort();waiting?.([])}
 function ask(title,items,label){
   return new Promise(resolve=>{
     waiting=resolve
     choices(m,title,items,{label,run:resolve},()=>resolve([]))
   }).finally(()=>waiting=null)
 }
 function status(){
   el.empty();m.setTitle(title)
   const line=el.createDiv(),bar=el.createEl('progress')
   el.createDiv('modal-button-container').createEl('button',{text:'取消'}).onclick=()=>{line.setText('正在停止…');stop()}
   return (text,i,total)=>{line.setText(text);if(total){bar.max=total;bar.value=i}}
 }
 p.busy=true;p.stopOrganizing=()=>m.close()
 m.modalEl.addClass('pos-dialog','pos-organize')
 m.onClose=()=>{closed=true;stop()}
 try{
   m.open()
   let update=status()
   update('检查中转站设置…')
   await p.provider.ready()
   if(signal.aborted)return
   const large=scope.filter(id=>mode==='assets'&&assets[id].external&&assets[id].size>50000000).map(id=>({id,text:assets[id].path+' · '+(assets[id].size/1e6).toFixed(2)+' MB'}))
   if(large.length){
     for(const x of await ask('迁入超过 50 MB 的外部文件？',large,'迁入所选并整理'))allowLarge.add(x.id)
     scope=scope.filter(id=>!large.some(x=>x.id===id)||allowLarge.has(id))
     for(const x of large)if(!allowLarge.has(x.id)){extra.push('未迁入 · '+x.text);skipped++}
     if(!scope.length||signal.aborted)return
     update=status()
   }
   update('正在校验本地快照…')
   state.snapshot=(await p.snapshot()).id
   await verify(p,state.snapshot)
   if(signal.aborted)return
   if(mode==='assets'){
     update('核对文件与引用…')
     const out=await maintain(p,scope,{signal,allowLarge})
     scope=out.ids;messages.push(...out.messages)
   }
   const catalog=topics(db),catalogHash=require('crypto').createHash('sha256').update(JSON.stringify(catalog)).digest('hex')
   for(const [i,id] of scope.entries()){
     if(signal.aborted)break
     const a=db.data.assets[id],name=a?path.basename(a.path):id
     try{
       if(!a||a.external||a.missing||mode==='knowledge'&&!known(a))throw Error('不在可整理范围内')
       const expected=version(a)
       if(!force&&a.organized?.[mode]===expected){skipped++;extra.push(name+' · 未变化');continue}
       update((i+1)+' / '+scope.length+'　'+name,i,scope.length)
       const cached=a.proposals?.[mode]
       const r=!force&&cached?.expected===expected&&cached.catalog===catalogHash?cached.result:
         await p.provider.analyze({asset:a,mode,signal,topics:catalog})
       if(signal.aborted)break
       if(version(db.asset(id))!==expected)throw Error('内容已变化')
       const {patch,pending:why}=plan(a,r,db.data.folders,mode)
       if(r.suggestion)messages.push(name+' · 建议（未执行） '+r.suggestion)
       if(r.reason)extra.push(name+' · '+r.reason)
       if(why.length){
         const text=preview(a,patch,db.data.folders)+'\n'+why.join('、')+(r.reason?' · '+r.reason:'')
         if(r!==cached?.result)await db.tx('暂存建议',{id,mode},()=>{
           const live=db.asset(id)
           if(version(live)!==expected)throw Error('文件已变化')
           ;(live.proposals??={})[mode]={expected,result:r,catalog:catalogHash}
           if(live.organized)delete live.organized[mode]
         })
         pending.push({id,expected,patch,text})
       }else{await commit(p,{id,expected,patch},messages);count++}
     }catch(e){if(!signal.aborted)errors.push(name+' · '+e.message)}
   }
   if(pending.length){
     const selected=signal.aborted?[]:await ask('确认修改 · '+pending.length+' 项',pending,'应用所选')
     if(!signal.aborted)update=status()
     for(const x of pending){
       if(signal.aborted||!selected.includes(x)){extra.push('未执行 · '+x.text);skipped++;continue}
       update('应用所选修改…')
       try{await commit(p,{...x,patch:{...x.patch,confirmSummary:true}},messages);count++}catch(e){errors.push(x.text+' · '+e.message)}
     }
   }
 }catch(e){errors.push(e.message)}
 finally{
   state.title=(signal.aborted?'已取消':errors.length?'整理结束':'整理完成')+' · '+count+' 项'+(skipped?' · 跳过 '+skipped:'')+(errors.length?' · 失败 '+errors.length:'')
   p.lastOrganization=state;p.busy=false;p.stopOrganizing=null;p.refreshAssets()
   if(!closed)report(m,state)
   else new Notice(state.title+'，可在命令面板查看上次整理结果')
   if(state.snapshot)await p.log('organize.end',{mode,count,skipped,failed:errors.length,snapshot:state.snapshot,cancelled:signal.aborted}).catch(()=>new Notice('未能写入整理日志'))
 }
}
exports.maintenance=async(p,items)=>{
 const allowLarge=new Set()
 for(const {id,expected,allowOver50MB} of items){
   const a=p.store.db.asset(id)
   if(version(a)!==expected)throw Error('文件已变化，请重新检查')
   if(allowOver50MB===true)allowLarge.add(id)
 }
 return maintain(p,items.map(x=>x.id),{allowLarge})
}
exports.explain=(p,mode,id,expected,r)=>{
 const db=p.store.db,a=db.asset(id)
 if(version(a)!==expected)throw Error('文件已变化，请更新请求')
 const {patch,pending}=plan(a,r,db.data.folders,mode)
 if(patch.newTopic||a.summaryManual&&patch.summary)throw Error('请先在界面确认新专题或手写摘要')
 return [mode==='knowledge'?'知识':'资产',preview(a,patch,db.data.folders),...pending].join(' · ')
}
exports.verify=verify
exports.codex=codex
exports.install=p=>{
 p.organize=(...args)=>run(p,...args).catch(e=>new Notice(e.message))
 p.saveSummary=async(id,text,old)=>{
   const a=p.store.db.asset(id)
   if((a.summary||'')!==old)throw Error('摘要已变化，请重新打开')
   return apply(p,id,{summary:text,manual:true},version(a))
 }
 p.register(()=>p.stopOrganizing?.())
 p.addCommand({id:'last-organization',name:'查看上次整理结果',callback:()=>{
   if(!p.lastOrganization)return new Notice('本次启动后尚未整理')
   const m=new Modal(p.app);m.modalEl.addClass('pos-dialog','pos-organize');m.open();report(m,p.lastOrganization)
 }})
}
