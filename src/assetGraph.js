'use strict'
// Build a read-only projection. Only indexed assets can become file nodes.
function build(data,cache,tags=true,related=false){
 const nodes=new Map(),edges=[],seen=new Set()
 const add=(id,label,type,extra={})=>{
   if(!nodes.has(id))nodes.set(id,{id,label,type,near:new Map(),...extra})
   return nodes.get(id)
 }
 const edge=(from,to,kind)=>{
   if(from===to||!nodes.has(from)||!nodes.has(to))return
   const key=JSON.stringify([from,to,kind])
   if(seen.has(key))return
   seen.add(key)
   const e={from,to,kind}
   edges.push(e)
   for(const [a,b] of [[from,to],[to,from]]){
     const map=nodes.get(a).near
     if(!map.has(b))map.set(b,[])
     map.get(b).push(e)
   }
 }
 for(const f of Object.values(data.folders))if(f.id.startsWith('f-'))add(f.id,f.name,'topic',{parent:f.parent})
 for(const n of nodes.values())if(n.parent)edge(n.parent,n.id,'层级')
 const files=new Map(),roots=new Set()
 function file(a,ordinary=false){
   const md=!a.external&&/\.md$/i.test(a.path)
   return add(a.id,a.path.split('/').pop().replace(/\.md$/i,''),md?'note':'file',{asset:a,ordinary})
 }
 for(const a of Object.values(data.assets)){
   if(!a.external&&!a.missing)files.set(a.path,a)
   const ids=a.folders.filter(id=>nodes.has(id)&&nodes.get(id).type==='topic')
   if(!(a.knowledge??(a.kind==='知识'||ids.length>0)))continue
   file(a);roots.add(a.id)
   for(const id of ids)edge(id,a.id,'归属')
 }
 // Include direct sources and backlinks without expanding into unrelated material.
 for(const [path,a] of files){
   if(!/\.md$/i.test(path)||(!related&&!roots.has(a.id)))continue
   for(const dst of Object.keys(cache.resolvedLinks?.[path]||{})){
     const b=files.get(dst)
     if(!b)continue
     const src=roots.has(a.id),dstRoot=roots.has(b.id)
     if(related?!(src||dstRoot):!(src&&dstRoot))continue
     file(a,!src);file(b,!dstRoot);edge(a.id,b.id,'引用')
   }
 }
 for(const n of nodes.values()){
   if(n.type!=='note'||n.asset.missing)continue
   const meta=cache.getCache(n.asset.path)
   if(!meta)continue
   n.headings=(meta.headings||[]).map(x=>x.heading)
   n.tags=cache.tags(meta)||[]
   if(tags&&!n.ordinary)for(const tag of n.tags){
     const id='tag:'+tag.normalize('NFC').toLowerCase()
     add(id,tag,'tag');edge(n.id,id,'标签')
   }
 }
 return {nodes,edges}
}
// Deterministic force layout, computed only when the visible graph changes.
function layout(list,edges){
 const m=new Map(list.map(n=>[n.id,n]))
 const lines=edges.map(e=>[m.get(e.from),m.get(e.to)]).filter(([a,b])=>a&&b)
 const count=list.length
 list.forEach((n,i)=>{
   const angle=i*2.39996-1.2,r=76*Math.sqrt(i)
   n.x=Math.cos(angle)*r*1.28;n.y=Math.sin(angle)*r
 })
 for(let k=0;k<85;k++){
   const alpha=1-k/88
   for(const n of list){n.dx=-n.x*.012;n.dy=-n.y*.023}
   function pull(a,b,f){
     const x=(b.x-a.x)*f,y=(b.y-a.y)*f
     a.dx+=x;a.dy+=y;b.dx-=x;b.dy-=y
   }
   for(let i=0;i<count;i++)for(let j=0;j<i;j++){
     const a=list[i],b=list[j],d=Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))
     pull(a,b,-Math.min(.8,42000/(d*d*d)))
   }
   for(const [a,b] of lines){
     const d=Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))
     pull(a,b,(d-112)*.115/d/Math.sqrt(Math.max(1,a.near.size/6,b.near.size/6)))
   }
   for(const n of list){
     n.x+=Math.max(-22,Math.min(22,n.dx))*alpha
     n.y+=Math.max(-22,Math.min(22,n.dy))*alpha
   }
 }
 return lines
}
module.exports={build,layout}
