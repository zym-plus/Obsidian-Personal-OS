'use strict'
const fs=require('fs'),io=fs.promises,path=require('path'),{createHash}=require('crypto')

// Visits and per-entry completion stamps must not invalidate a content decision.
function version(a){
  return createHash('sha256').update(JSON.stringify([
    a.id,a.path,a.identity,a.size,a.mtime,!!a.external,!!a.missing,
    a.kind,a.knowledge,a.knowledgeSource,a.summary,!!a.summaryManual,
    [...a.folders].sort().map(id=>[id,a.topicSources?.[id]])
  ])).digest('hex')
}
async function current(db,a,expected){
  const file=db.abs(a.path),s=await io.lstat(file)
  if(a.missing||!s.isFile()||a.size!==s.size||a.mtime!==s.mtimeMs||
    (a.identity&&a.identity!==s.dev+'-'+s.ino)||version(a)!==expected)
    throw Error('文件或关联已变化，请重新整理')
  return s
}
function destination(a,name){
  if(typeof name!=='string')throw Error('文件名无效')
  name=name.trim().normalize('NFC')
  if(!name||/^[.]|[\\/:*?"<>|#\[\]^\x00-\x1f]/.test(name))throw Error('文件名无效')
  const ext=path.extname(a.path)
  if(!path.extname(name)&&ext)name+=ext
  if(path.extname(name)!==ext||Buffer.byteLength(name)>250)throw Error('不能更改扩展名或使用过长的文件名')
  return path.join(path.dirname(a.path),name)
}
function apply(p,id,patch,expected){
  const db=p.store.db,{mode,manual=false,name,summary,knowledge,topics=[],removeTopics=[]}=patch
  const info={id,mode,manual,topics,removeTopics,knowledge}
  return db.tx('整理',info,async()=>{
    const a=db.asset(id)
    await current(db,a,expected)
    if(mode!==undefined&&!['assets','knowledge'].includes(mode))throw Error('整理入口无效')
    if(typeof manual!=='boolean'||!Array.isArray(topics)||!Array.isArray(removeTopics))throw Error('整理参数无效')
    if(mode==='knowledge'&&(a.knowledge===false||(!a.knowledge&&a.kind!=='知识'&&!a.folders.some(f=>f.startsWith('f-')))))throw Error('不在知识范围内')
    if(knowledge!==undefined&&typeof knowledge!=='boolean')throw Error('知识标记无效')
    if(summary!==undefined){
      if(typeof summary!=='string')throw Error('摘要无效')
      if(a.summaryManual&&!manual&&!patch.confirmSummary&&summary.trim()!==a.summary)throw Error('保留手写摘要')
      info.summaryChanged=summary.trim()!==(a.summary||'')
    }
    for(const f of [...topics,...removeTopics]){
      if(typeof f!=='string'||!f.startsWith('f-')||!db.data.folders[f]||topics.includes(f)&&removeTopics.includes(f))throw Error('专题无效')
    }
    if(topics.length&&(knowledge??a.knowledge)===false)throw Error('普通资产不能加入专题')
    if(name!==undefined){
      const dst=destination(a,name)
      if(dst!==a.path){
        info.dst=dst
        await db.moveIndexed(id,dst,async(old,next)=>{
          const file=p.app.vault.getAbstractFileByPath(old)
          if(!file)throw Error('Obsidian 尚未识别该文件')
          await p.app.fileManager.renameFile(file,next)
        },info)
      }
    }
    db.cache(a,true)
    const source=manual?'manual':'ai'
    if(summary!==undefined&&(manual||patch.confirmSummary||!a.summaryManual)){
      a.summary=summary.trim()
      a.summaryManual=!!a.summary&&manual
    }
    if(knowledge!==undefined&&(manual||a.knowledge!==knowledge)){
      a.knowledge=knowledge;a.knowledgeSource=source
      if(/\.md$/i.test(a.path))a.kind=knowledge?'知识':'文档'
    }
    for(const f of removeTopics){
      a.folders=a.folders.filter(k=>k!==f)
      if(a.topicSources)delete a.topicSources[f]
    }
    for(const f of topics){
      if(!a.folders.includes(f)||manual){
        ;(a.topicSources??={})[f]=source
        if(!a.folders.includes(f))a.folders.push(f)
      }
    }
    if(mode&&a.proposals)delete a.proposals[mode]
    if(mode)(a.organized??={})[mode]=version(a)
    db.cache(a)
    return a
  })
}
async function hash(db,a,signal){
  const h=createHash('sha256')
  for await(const buf of fs.createReadStream(db.abs(a.path),{flags:fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW,signal}))h.update(buf)
  return h.digest('hex')
}
function protectedFile(p,a){
  if(a.external)return false
  const links=p.app.metadataCache?.resolvedLinks
  if(!links||Object.values(links).some(refs=>refs?.[a.path]))return true
  return p.app.workspace?.getLeavesOfType?.('markdown').some(l=>l.view.file?.path===a.path)
}
async function externalCheck(db,a){
  const src=await io.realpath(a.path)
  if(!path.isAbsolute(a.path)||src!==a.path||!path.relative(await io.realpath(db.base),src).startsWith('..'+path.sep))throw Error('外部路径异常')
  for(let dir=path.dirname(src);dir!==path.dirname(dir);dir=path.dirname(dir)){
    if(/^(node_modules|Library|\.git)$|\.(app|bundle|photoslibrary)$/i.test(path.basename(dir)))throw Error('保留软件或系统目录中的文件')
    for(const mark of ['.obsidian','.git']){
      const exists=await io.lstat(path.join(dir,mark)).catch(e=>{if(e.code!=='ENOENT')throw e})
      if(exists)throw Error('保留其他仓库内的文件')
    }
  }
}
async function merge(p,keep,drop,trash,signal){
  const db=p.store.db,info={id:keep.id,duplicate:drop.id,src:drop.path,dst:keep.path}
  const v=version(keep),w=version(drop)
  await db.tx('合并归属',info,async()=>{
    keep=db.asset(keep.id);drop=db.asset(drop.id)
    await current(db,keep,v);await current(db,drop,w)
    if(protectedFile(p,drop))throw Error('重复文件可能仍被引用，已保留')
    if(keep.summary&&drop.summary&&keep.summary!==drop.summary||
      keep.knowledge!==undefined&&drop.knowledge!==undefined&&keep.knowledge!==drop.knowledge||
      keep.kind&&drop.kind&&keep.kind!==drop.kind)throw Error('重复文件的摘要或分类不同，已保留')
    if(await hash(db,keep,signal)!==await hash(db,drop,signal))throw Error('内容已变化，已保留')
    signal?.throwIfAborted()
    db.cache(keep,true)
    for(const f of drop.folders){
      if(f.startsWith('f-')&&(!keep.folders.includes(f)||drop.topicSources?.[f]!=='ai')){
        ;(keep.topicSources??={})[f]=drop.topicSources?.[f]||'manual'
      }
      if(!keep.folders.includes(f))keep.folders.push(f)
    }
    if(drop.summary&&(!keep.summary||drop.summaryManual)){
      keep.summary=drop.summary;keep.summaryManual=!!drop.summaryManual
    }
    if(drop.knowledge!==undefined&&(keep.knowledge===undefined||drop.knowledgeSource==='manual')){
      keep.knowledge=drop.knowledge;keep.knowledgeSource=drop.knowledgeSource
    }
    if(drop.kind&&!keep.kind)keep.kind=drop.kind
    if(drop.opened)keep.opened=Math.max(keep.opened||0,drop.opened)
    db.cache(keep)
  })
  const saved=version(keep)
  // Persist and verify every relationship before asking the OS to recycle a copy.
  try{
    await db.tx('重复回收',info,async()=>{
      await current(db,db.asset(keep.id),saved)
      await current(db,db.asset(drop.id),w)
      if(protectedFile(p,drop))throw Error('仍被引用')
      await db.checkRev()
      signal?.throwIfAborted()
      await trash(db.abs(drop.path))
      db.cache(drop,true)
      delete db.data.assets[drop.id]
    })
  }catch(e){throw Error('已合并归属到 '+keep.path+'，请核对重复文件，'+e.message)}
}
async function maintain(p,ids,{signal,allowLarge}={}){
  const db=p.store.db,messages=[],out=[],groups=new Map(),seen=new Map()
  const trash=p.trashItem||((src)=>require('electron').shell.trashItem(src))
  for(const id of new Set(ids)){
    if(signal?.aborted)break
    const a=db.data.assets[id]
    try{
      if(!a)throw Error('资产不存在')
      const expected=version(a)
      await current(db,a,expected)
      if(a.external&&a.size>50_000_000&&allowLarge!==true&&!allowLarge?.has?.(id))throw Error('超过 50 MB，等待确认')
      if(a.external)await externalCheck(db,a)
      const key=a.size+'|'+path.extname(a.path).toLowerCase()
      if(!groups.has(key))groups.set(key,[])
      groups.get(key).push({a,expected})
    }catch(e){messages.push((a?.path||id)+' · '+e.message)}
  }
  for(const group of groups.values()){
    group.sort((x,y)=>Number(!!x.a.external)-Number(!!y.a.external)||Number(!!protectedFile(p,y.a))-Number(!!protectedFile(p,x.a)))
    for(const {a,expected} of group){
      if(signal?.aborted)return {ids:out,messages}
      const old=a.path
      try{
        await current(db,a,expected)
        const key=group.length>1&&a.size?path.extname(old).toLowerCase()+await hash(db,a,signal):null
        const keep=key&&seen.get(key)
        if(keep){
          await merge(p,keep,a,trash,signal)
          messages.push(old+' → '+keep.path+' · 已合并归属，重复文件已移至废纸篓')
          continue
        }
        let saved=a
        if(a.external){
          const folders=[...a.folders]
          saved=await db.importFile(old,null,trash,{id:a.id,
            matches:(item,s)=>!signal?.aborted&&version(item)===expected&&item.size===s.size&&item.mtime===s.mtimeMs,
            check:item=>!signal?.aborted&&folders.every(f=>item.folders.includes(f))})
          messages.push(old+' → '+saved.path+(saved.warning?' · '+saved.warning:' · 已迁入，源文件已移至废纸篓'))
        }
        if(key)seen.set(key,saved)
        out.push(saved.id)
      }catch(e){messages.push(old+' · '+e.message)}
    }
  }
  return {ids:out,messages}
}
module.exports={apply,maintain,version}
