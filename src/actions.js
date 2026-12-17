'use strict'
const {Notice,Modal}=require('obsidian'),fs=require('fs').promises,path=require('path'),{createHash}=require('crypto')
const specs=new Map(Object.entries({organize:'sssj',maintainAssets:'j',folder:'sF',link:'sfF',unlink:'sf',importFile:'sF',external:'sF',note:'sFS',create:'sS',add:'ks',toggle:'ksb',edit:'kss',ref:'dss'}))
function validate(ops,today){
 if(!Array.isArray(ops)||!ops.length)throw Error('操作请求需要非空数组')
 for(const {op,args} of ops){
   const s=specs.get(op)
   if(!s||!Array.isArray(args)||args.length<s.replace(/[A-Z]/g,'').length||args.length>s.length)throw Error('未知操作或参数数量错误')
   args.forEach((x,i)=>{
     const type=s[i]
     if(type==='j'&&x&&typeof x==='object')return
     if(type==='F'&&x===null)return
     if(type==='b'?typeof x!=='boolean':typeof x!=='string'||(type!=='S'&&!x.trim())||
       (type==='d'&&x!==today)||(type==='k'&&x!==today&&!/^p-[a-zA-Z0-9-]+$/.test(x))||
       (type.toLowerCase()==='f'&&!/^[pf]-[a-zA-Z0-9-]+$/.test(x)))throw Error('不合法的操作参数 '+op)
   })
   if(op==='maintainAssets'){
     if(ops.length!==1||!Array.isArray(args[0])||!args[0].length||args[0].some(x=>!/^a-[\w-]+$/.test(x.id)||!/^[a-f0-9]{64}$/.test(x.expected)))throw Error('请单独提交资产维护清单')
   }
   if(op==='organize'){
     if(!['assets','knowledge'].includes(args[0])||!/^a-[\w-]+$/.test(args[1])||!/^[a-f0-9]{64}$/.test(args[2])||!['high','low'].includes(args[3]?.confidence))throw Error('整理参数错误')
   }
   if(['external','importFile'].includes(op)&&!path.isAbsolute(args[0]))throw Error('需要绝对路径')
 }
}
function confirmBatch(p,ops){
 const app=p.app
 return new Promise(resolve=>{
    const m=new Modal(app);m.modalEl?.classList.add('pos-dialog','pos-batch');m.setTitle('确认执行 '+ops.length+' 项本地操作？')
    if(ops[0].op==='maintainAssets')m.contentEl.createEl('p',{text:'迁入外部文件并合并同格式重复项。核验后原件移至废纸篓。超过 50 MB 的文件仅处理列明同意的项目。'})
    const lines=ops.map(({op,args})=>{
      if(op==='maintainAssets')return args[0].map(x=>{
        const a=p.store.db.asset(x.id)
        return a.path+' · '+(a.size/1e6).toFixed(2)+' MB'+(a.external&&a.size>50000000?(x.allowOver50MB===true?' · 同意迁入':' · 跳过'):'')
      }).join('\n')
      if(op==='organize')return require('./actionsOrganize').explain(p,...args)
      return JSON.stringify({op,args},null,2)
    })
    const pre=m.contentEl.createEl('pre',{text:lines.join('\n\n')})
    pre.style.cssText='max-height:50vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;'
    const row=m.contentEl.createDiv('modal-button-container')
    row.createEl('button',{text:'取消'}).onclick=()=>m.close()
    row.createEl('button',{text:'创建快照并执行',cls:'mod-cta'}).onclick=()=>{resolve(true);m.close()}
    m.onClose=()=>resolve(false);m.open()
 })
}
async function applyBatch(p){
 if(p.busy)throw Error('已有批次正在执行')
 p.busy=true
 try{
 const file=x=>path.join(p.base,'系统',x),out=file('操作结果.json')
 const raw=await fs.readFile(file('操作请求.json'),'utf8'),ops=JSON.parse(raw)
 validate(ops,p.tasks.today())
 const id=createHash('sha256').update(JSON.stringify(ops)).digest('hex')
 const state={id,results:[],status:'执行中'}
 async function write(){
   const temp=out+'.'+Date.now()+'.tmp'
   await fs.writeFile(temp,JSON.stringify(state,null,2),{flag:'wx'})
   await fs.rename(temp,out)
 }
 const mark=file('批次-'+id+'.json')
 if(!await confirmBatch(p,ops))return
 state.snapshot=(await p.snapshot()).id
 if(ops.some(x=>['organize','maintainAssets'].includes(x.op)))await require('./actionsOrganize').verify(p,state.snapshot)
 try{await fs.writeFile(mark,JSON.stringify({snapshot:state.snapshot}),{flag:'wx'})}
 catch(e){if(e.code==='EEXIST')throw Error('该批请求已经提交，请核对日志');throw e}
 try{
    await write()
    for(const {op,args} of ops){
       const isTask=['create','add','toggle','edit','ref'].includes(op)
       const result=op==='maintainAssets'?await require('./actionsOrganize').maintenance(p,...args):op==='organize'?await require('./actionsOrganize').codex(p,...args):isTask?await p.tasks[op==='ref'?'link':op](...args):await p.store.db[op](...args)
       const last={op,id:typeof result==='string'?result:result?.id||result?.date,path:result?.file?.path||result?.path}
       if(result?.messages)last.messages=result.messages
       if(result?.ids)last.ids=result.ids
       if(op==='add')last.task=result.tasks.at(-1).id
       state.results.push(last)
       await p.log('batch.step',{id,index:state.results.length,op:last.op,asset:last.id,path:last.path,task:last.task})
       await write()
    }
    const messages=state.results.flatMap(x=>x.messages||[])
    if(messages.length){
      p.lastOrganization={title:'操作结果',messages,snapshot:state.snapshot,extra:[],errors:[]}
      p.app.commands.executeCommandById('personal-os:last-organization')
    }
    state.status='已完成';new Notice('已完成 '+ops.length+' 项操作')
 }catch(e){state.status='中止';state.error=e.message;throw e}
 finally{p.refreshAssets();await write();await p.log('batch.end',{id,status:state.status,count:state.results.length,snapshot:state.snapshot})}
 }finally{p.busy=false}
}
module.exports={applyBatch,validate}
