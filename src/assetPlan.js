'use strict'
const path=require('path')
function known(a){return a.knowledge??(a.kind==='知识'||a.folders.some(id=>id.startsWith('f-')))}
function plan(a,r,folders,mode){
 if(!['assets','knowledge'].includes(mode)||mode==='knowledge'&&!known(a))throw Error('超出整理范围')
 if(!['high','low'].includes(r.confidence))throw Error('缺少置信度')
 const patch={mode},pending=[]
 const ids=k=>{
   const v=r[k]??[]
   if(!Array.isArray(v)||v.some(f=>typeof f!=='string'||!f.startsWith('f-')||!Object.hasOwn(folders,f)))throw Error('无效专题')
   return [...new Set(v)]
 }
 const adds=ids('topics'),removes=ids('removeTopics').filter(f=>a.folders.includes(f))
 if(r.knowledge!==undefined&&typeof r.knowledge!=='boolean'||adds.some(f=>removes.includes(f))||r.knowledge===false&&(adds.length||r.newTopic))throw Error('分类建议冲突')
 for(const [k,max] of [['name',160],['summary',160],['newTopic',60]]){
   if(r[k]!=null&&(typeof r[k]!=='string'||r[k].length>max||/[\r\n]/.test(r[k])))throw Error('字段无效 '+k)
 }
 if(r.name&&r.name!==path.basename(a.path))patch.name=r.name
 if(r.summary?.trim()&&r.summary.trim()!==a.summary){
   patch.summary=r.summary.trim()
   if(a.summaryManual)pending.push('替换手写摘要')
 }
 if(r.knowledge===false&&known(a)){
   pending.push('移出知识')
   patch.knowledge=false
   patch.removeTopics=a.folders.filter(f=>f.startsWith('f-'))
 }else{
   if(removes.length){patch.removeTopics=removes;pending.push('移除专题归属')}
   const ancestors=new Set()
   for(const f of [...adds,...a.folders.filter(f=>!removes.includes(f))]){
     for(let j=folders[f]?.parent;j&&!ancestors.has(j);j=folders[j]?.parent)ancestors.add(j)
   }
   const topics=adds.filter(f=>!ancestors.has(f)&&!a.folders.includes(f))
   if(topics.length)patch.topics=topics
   if(r.newTopic?.trim()){patch.newTopic=r.newTopic.trim();pending.push('新增专题')}
   if(topics.length+(patch.newTopic?1:0)>3)pending.push('跨多个专题')
   if((topics.length||patch.newTopic||r.knowledge===true)&&!known(a)){
     if(a.knowledge===false)pending.push('重新纳入知识')
     patch.knowledge=true
   }else if(known(a)&&removes.length)patch.knowledge=true
 }
 if(r.confidence==='low'&&Object.keys(patch).length>1)pending.push('判断不确定')
 return {patch,pending}
}
function describe(a,b,folders){
 const name=x=>path.basename(x.path),parts=[name(a)+(a.path!==b.path?' → '+name(b):'')]
 if((a.summary||'')!==(b.summary||''))parts.push((a.summary||'无摘要')+' → '+(b.summary||'无摘要'))
 if(known(a)!==known(b))parts.push(known(b)?'纳入知识':'移出知识')
 for(const id of b.folders)if(!a.folders.includes(id))parts.push('加入 '+(folders[id]?.name||id))
 for(const id of a.folders)if(!b.folders.includes(id))parts.push('移出 '+(folders[id]?.name||id))
 if(parts.length===1)parts.push('无需修改')
 return parts.join(' · ')
}
module.exports={known,plan,describe}
