'use strict'
// Only this module writes the relationship index. The plugin and the offline CLI share it.
const fs=require('fs'), io=fs.promises, path=require('path')
const {createHash,randomUUID}=require('crypto')
const root='全部资产/', fold=s=>s.normalize('NFC').toLowerCase()
const uid=p=>p+'-'+randomUUID()
function valid(s) {
  s=String(s||'').trim().normalize('NFC')
  if(!s || /^[.]/.test(s) || /[\\/:\x00-\x1f]/.test(s) || Buffer.byteLength(s)>250) throw Error('名称为空、太长或包含无效字符')
  return s
}
async function stat(f) {
  try { return await io.lstat(f) } catch(e) { if(e.code!=='ENOENT') throw e }
}
async function digest(p) {
  const hash=createHash('sha256')
  for await (const buf of fs.createReadStream(p,{flags:fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW})) hash.update(buf)
  return hash.digest('hex')
}
function facts(s){return {size:s.size,mtime:s.mtimeMs,identity:s.dev+'-'+s.ino}}
function same(a,b){return a&&b&&a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs}
class AssetStore {
  constructor(base){
    this.base=path.resolve(base)
    this.index=path.join(base,'系统/资产索引.json')
    this.logPath=path.join(base,'系统/资产操作.jsonl')
    this.queue=Promise.resolve()
    this.paths=new Map()
    this.members=new Map()
    this.sizes=new Map()
    this.identities=new Map()
  }
  abs(p){return path.isAbsolute(p)?p:path.join(this.base,p)}
  async checkRoots(){
    for(const name of ['系统','全部资产']){
      const p=this.abs(name)
      const s=await stat(p)
      if(!s?.isDirectory()) throw Error(name+' 必须是本地实体目录')
    }
    for(const p of [this.index,this.logPath]) if((await stat(p))?.isSymbolicLink()) throw Error('索引或日志路径异常')
  }
  async init(){
    await this.checkRoots()
    this.rev=await stat(this.index)
    if(this.rev) this.data=JSON.parse(await io.readFile(this.index,'utf8'))
    else {
      if(await stat(this.logPath)) throw Error('已有日志但缺少资产索引，请先恢复快照')
      this.data={version:1,folders:{},assets:{}}
      for(let [name,id,parent=null] of [['人工智能','f-ai'],['深度学习','f-dl','f-ai'],['数学','f-math'],['计算机网络','f-net']]) this.data.folders[id]={name,id,parent}
      await this.save()
    }
    if(this.data.version!==1) throw Error('未知索引版本')
    this.rebuild()
    return this
  }
  rebuild(){
    this.identities.clear();this.paths.clear();this.members.clear();this.sizes.clear()
    for(const a of Object.values(this.data.assets)) this.cache(a)
  }
  cache(a,remove=false){
    if(!a.external && (!a.path.startsWith(root)||a.path.split('/').includes('..'))) throw Error('索引路径异常')
    if(a.identity&&!a.external){
      if(!remove)this.identities.set(a.identity,a)
      else if(this.identities.get(a.identity)===a)this.identities.delete(a.identity)
    }
    const key=fold(a.path)
    // A displaced record keeps its old path for repair, but never shadows the live file.
    if(remove){
      if(this.paths.get(key)===a)this.paths.delete(key)
    }else if(!a.missing||!this.paths.has(key))this.paths.set(key,a)
    const put=(map,k)=>{
      if(!map.has(k)) map.set(k,new Set())
      if(remove)map.get(k).delete(a.id);else map.get(k).add(a.id)
    }
    for(const f of a.folders) put(this.members,f)
    if(!a.external) put(this.sizes,a.size)
  }
  list(id) {
    if(id?.startsWith('f-')&&this.data.folders[id]){
      const children=new Map(),seen=new Set(),queue=[id],ids=new Set()
      for(const f of Object.values(this.data.folders)){
        if(!f.id.startsWith('f-')||!f.parent)continue
        if(!children.has(f.parent))children.set(f.parent,[])
        children.get(f.parent).push(f.id)
      }
      for(const fid of queue){
        if(seen.has(fid))continue
        seen.add(fid)
        for(const aid of this.members.get(fid)||[])ids.add(aid)
        for(const child of children.get(fid)||[])queue.push(child)
      }
      return Array.from(ids,k=>this.data.assets[k]).filter(a=>a.knowledge!==false)
    }
    if(this.data.folders[id]) return Array.from(this.members.get(id)||[],k=>this.data.assets[k])
    if(id&&!['all','loose','recent'].includes(id))return []
    const all=Object.values(this.data.assets)
    return id==='loose'?all.filter(a=>!a.folders.length):id==='recent'?all.filter(a=>a.opened):all
  }
  search(q,limit=40){
    const result=[], term=fold(q)
    for(const a of this.paths.values()){
      if(fold(path.basename(a.path)).includes(term))result.push(a)
      if(result.length>=limit)break
    }
    return result
  }
  async log(op,info={}){await io.appendFile(this.logPath,JSON.stringify({time:new Date().toISOString(),op,...info})+'\n',{mode:0o600})}
  async checkRev(){
    const live=await stat(this.index)
    if((this.rev||live)&&!same(this.rev,live))throw Error('资产索引已由其他进程更新，请重新加载仓库')
  }
  async save(){
    const tmp=this.abs('系统/.assets-'+randomUUID()+'.tmp')
    const contents=JSON.stringify(this.data,null,2)+'\n'
    const handle=await io.open(tmp,'wx',0o600)
    try {
      try {await handle.writeFile(contents);await handle.sync()}finally{await handle.close()}
      await this.checkRev()
      await io.rename(tmp,this.index)
    }catch(e){
      await io.unlink(tmp).catch(()=>{})
      throw e
    }
    this.rev=await stat(this.index)
    if((await io.readFile(this.index,'utf8'))!==contents) throw Error('索引回读校验失败')
  }
  tx(op,info,fn){
    const run=async()=>{
      await this.checkRoots()
      await this.checkRev()
      try{
        const value=await fn()
        if(value===false)return
        await this.save()
        await this.log(op,info)
        return value
      }catch(e){
        try{this.data=JSON.parse(await io.readFile(this.index,'utf8'));this.rebuild()}catch{}
        await this.log('失败',{opFailed:op,...info,error:e.message}).catch(()=>{})
        throw e
      }
    }
    const pending=this.queue.then(run)
    this.queue=pending.catch(()=>{})
    return pending
  }
  folderBy(id){
    const f=this.data.folders[id]
    if(!f?.id)throw Error('找不到该目录')
    return f
  }
  asset(id){
    const a=this.data.assets[id]
    if(!a?.id)throw Error('找不到该资产')
    return a
  }
  folder(name,parent=null,id=uid('f')){
    name=valid(name)
    return this.tx('目录',{name,parent,id},()=>{
      if(!/^(f|p)-[\w-]+$/.test(id))throw Error('无效目录编号')
      if(parent)this.folderBy(parent)
      for(let p=parent;p;p=this.folderBy(p).parent)if(p===id)throw Error('不可移动到自身或下级目录')
      if(id.startsWith('f-')&&Object.values(this.data.folders).some(f=>f.id!==id&&f.id.startsWith('f-')&&f.parent===parent&&fold(f.name)===fold(name)))throw Error('此处已有同名专题')
      this.data.folders[id]={id,parent,name}
      return id
    })
  }
  removeFolder(id){
    return this.tx('移除目录',{id},()=>{
      this.folderBy(id)
      if(!id.startsWith('f-'))throw Error('请通过项目页管理项目')
      if(Object.values(this.data.folders).some(f=>f.parent===id))throw Error('请先移走子专题')
      for(const aid of [...(this.members.get(id)||[])]) this.assign(this.asset(aid),null,id)
      delete this.data.folders[id]
    })
  }
  assign(a,to,from){
    if(to)this.folderBy(to)
    this.cache(a,true)
    if(from)a.folders=a.folders.filter(f=>f!==from)
    if(to&&!a.folders.includes(to))a.folders.push(to)
    if(from?.startsWith('f-')&&a.topicSources)delete a.topicSources[from]
    if(to?.startsWith('f-')){
      ;(a.topicSources??={})[to]='manual'
      a.knowledge=true;a.knowledgeSource='manual'
      if(/\.md$/i.test(a.path))a.kind='知识'
    }
    this.data.assets[a.id]=a
    this.cache(a)
    return a
  }
  link(id,to,from=null){return this.tx('关联',{id,to,from},()=>this.assign(this.asset(id),to,from))}
  unlink(id,from){return this.link(id,null,from)}
  touch(id){return this.tx('访问',{id},()=>{this.asset(id).opened=Date.now()})}
  classify(id,kind){return this.tx('类型',{id,kind},()=>{
    const a=this.asset(id)
    a.kind=kind;a.knowledge=kind==='知识';a.knowledgeSource='manual'
  })}
  async unique(name){
    const file=path.parse(valid(name))
    for(let n=0;;n++){
      const next=root+file.name+(n?' ('+n+')':'')+file.ext
      if(!this.paths.has(fold(next))&&!await stat(this.abs(next)))return next
    }
  }
  note(title,folder=null,text=''){
    const info={folder}
    return this.tx('新建笔记',info,async()=>{
      if(folder)this.folderBy(folder)
      const p=info.path=await this.unique(valid(title).replace(/\.md$/i,'')+'.md')
      await io.writeFile(this.abs(p),text,{flag:'wx'})
      return this.assign({id:info.id=uid('a'),path:p,folders:[],...facts(await stat(this.abs(p)))},folder)
    })
  }
  external(src,folder=null){
    return this.tx('外部入口',{src,folder},async()=>{
      if(!path.isAbsolute(src)) throw Error('请输入绝对路径')
      src=await io.realpath(src)
      if(src.startsWith(this.base+'/'))throw Error('仓库内文件请直接关联')
      return this.assign(this.paths.get(fold(src))||{id:uid('a'),path:src,external:true,folders:[],...facts(await stat(src))},folder)
    })
  }
  importFile(src,folder=null,trash=null,migrate=null){
    const info={src,folder}
    let original
    return this.tx('导入',info,async()=>{
      if(folder)this.folderBy(folder)
      if(!path.isAbsolute(src))throw Error('无法获取 Finder 路径')
      original=await stat(src)
      if(!original?.isFile())throw Error('仅可拖入实体文件，目录可添加为外部入口')
      src=await io.realpath(src)
      const inside=path.relative(this.base,src)
      if(!inside.startsWith('../')){
        if(!inside.startsWith(root))throw Error('请勿移动仓库内的管理记录')
        return this.assign(this.paths.get(fold(inside))||{id:uid('a'),path:inside,folders:[],...facts(original)},folder)
      }
      if(trash){
        if(!migrate&&this.paths.get(fold(src))?.external)throw Error('已登记为外部入口，请用资产整理迁入或按住 Option 复制')
        for(let dir=path.dirname(src);dir!==path.dirname(dir);dir=path.dirname(dir)){
          if(this.paths.get(fold(dir))?.external){
            if(migrate)throw Error('已登记外部目录中的文件由原工程管理，保留源文件')
            info.retained='外部工程中的原件已保留，仅导入副本'
            trash=null
          }
          if(await stat(path.join(dir,'.obsidian')))throw Error('源文件位于其他笔记库，请按住 Option 拖入以复制')
        }
      }
      const existing=migrate?this.asset(migrate.id):null
      if(existing&&(!existing.external||existing.path!==src||!migrate.matches(existing,original)))throw Error('外部入口已变化')
      const hash=info.sha256=await digest(src)
      for(const id of existing?[]:this.sizes.get(original.size)||[]){
        const a=this.asset(id)
        if(a.missing||fold(path.extname(a.path))!==fold(path.extname(src)))continue
        const p=this.abs(a.path),s=await stat(p)
        if(!s?.isFile()||s.size!==original.size)continue
        if(a.sha256&&a.mtime===s.mtimeMs&&a.sha256!==hash)continue
        if(await digest(p)===hash){
          info.reused=id
          return this.assign(a,folder)
        }
      }
      const space=await io.statfs(this.abs(root))
      if(space.bavail*space.bsize<original.size+1024*1024)throw Error('可用空间不足，源文件已保留')
      const dst=info.path=await this.unique(path.basename(src))
      const tmp=this.abs(root+'.'+uid('import')+'.tmp'), dest=this.abs(dst)
      await this.log('导入准备',info)
      await io.copyFile(src,tmp,fs.constants.COPYFILE_EXCL)
      try{
      const fd=await io.open(tmp,'r')
      try{await fd.sync()}finally{await fd.close()}
      if(await digest(tmp)!==hash||!same(original,await stat(src))) throw Error('文件变化，停止导入，保留源文件')
      // Atomic no-clobber publication. No extra hard link remains in the vault.
      await io.link(tmp,dest)
      }finally{await io.unlink(tmp)}
      if(existing){
        this.cache(existing,true)
        info.id=existing.id
        Object.assign(existing,{path:dst,external:false,missing:false,sha256:hash,...facts(await stat(dest))})
        this.cache(existing)
        return existing
      }
      return this.assign({id:info.id=uid('a'),path:dst,folders:[],sha256:hash,...facts(await stat(dest))},folder)
    }).then(async a=>{
      if(info.reused)return {...a,reused:true}
      if(info.retained)return {...a,warning:info.retained}
      if(trash&&info.path){
        try{
          if(await digest(this.abs(info.path))!==info.sha256||await digest(src)!==info.sha256||!same(original,await stat(src)))throw Error('导入后文件发生变化')
          // save() already compared every persisted byte. Check the same revision before recovery.
          await this.checkRev()
          const checked=this.data.assets[info.id]
          if(checked?.path!==info.path||(folder&&!checked.folders.includes(folder)))throw Error('未确认关联')
          if(migrate&&!migrate.check(checked))throw Error('关联或权限已变化，源文件保留')
          await trash(src)
          await this.log('源文件已回收',info)
        }catch(e){
          await this.log('请核对源文件',{...info,error:e.message}).catch(()=>{})
          return {...a,warning:e.message}
        }
      }
      return a
    })
  }
  // Startup inventory contains paths and stats only. Vault event batches reconcile external changes.
  reconcile(entries,deleted=[],full=false){
    const info={count:0,deleted:deleted.length}
    return this.tx('增量对账',info,async()=>{
      const removed=new Set(deleted.map(fold))
      if(full){
        const live=new Set(entries.map(e=>fold(e.path)))
        for(const [key,a] of this.paths)if(!a.external&&!live.has(key))removed.add(key)
      }
      for(const key of removed){
        const a=this.paths.get(key)
        if(a&&!a.missing){
          a.missing=true
          if(a.identity)this.identities.set(a.identity,a)
          info.count++
        }
      }
      for(const e of entries){
        if(!e.path.startsWith(root))continue
        const known=this.paths.get(fold(e.path))
        if(known&&!known.missing&&known.path===e.path&&known.size===e.size&&Math.abs(known.mtime-e.mtime)<1)continue
        const s=await stat(this.abs(e.path))
        if(!s?.isFile())continue
        const f=facts(s)
        const previous=this.identities.get(f.identity)
        let moved=null
        if(previous&&previous!==known&&previous.size===s.size&&previous.mtime===s.mtimeMs){
          // Finder can publish the new name before reporting removal of the old name.
          // A live hard link at the previous path is a distinct asset.
          const old=await stat(this.abs(previous.path))
          if(!old||facts(old).identity!==f.identity)moved=previous
        }
        if(moved&&known)known.missing=true
        const a=moved||(!known?.missing||known.identity===f.identity?known:null)||{id:uid('a'),folders:[]}
        if(a.path)this.cache(a,true)
        if(a.size!==s.size||a.mtime!==s.mtimeMs)delete a.sha256
        Object.assign(a,f,{path:e.path,missing:false})
        this.data.assets[a.id]=a
        this.cache(a);info.count++
      }
      return info.count>0
    })
  }
  rename(id,dst,move){
    const info={id,dst}
    return this.tx('重命名',info,()=>this.moveIndexed(id,dst,move,info))
  }
  async moveIndexed(id,dst,move,info){
      const a=this.asset(id)
      info.src=a.path
      if(a.external||!dst.startsWith(root)||dst.split('/').some(x=>!x||x.startsWith('.')))throw Error('不允许移出全部资产')
      const other=this.paths.get(fold(dst))
      if(other&&other!==a)throw Error('同名文件已存在')
      if(move){
        if(await stat(this.abs(dst)))throw Error('同名文件已存在')
        await move(a.path,dst)
      }
      const s=await stat(this.abs(dst))
      if(!s?.isFile())throw Error('重命名后未找到文件')
      this.cache(a,true)
      Object.assign(a,{path:dst,missing:false},facts(s))
      this.cache(a)
  }
}
module.exports=AssetStore
