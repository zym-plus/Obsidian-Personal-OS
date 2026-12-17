const {test}=require('node:test')
const assert=require('node:assert/strict')
const {build,layout}=require('../../src/assetGraph')
function sample(){
 const folders={'f-a':{id:'f-a',name:'A'},'f-b':{id:'f-b',name:'B',parent:'f-a'},'p-x':{id:'p-x',name:'项目'}}
 const assets={}
 for(const id of ['a','b','c','d','e','f','g','h'])assets[id]={id,path:id+'.md',folders:[]}
 assets.a.folders=['f-a','f-b','p-x']
 assets.b.kind='知识'
 assets.e.folders=['p-x']
 assets.g.external=true;assets.g.folders=['f-b']
 assets.h.missing=true;assets.h.folders=['f-b']
 const cache={resolvedLinks:{'a.md':{'b.md':3,'a.md':1,'c.md':1},'b.md':{'a.md':1},'c.md':{'e.md':1},'d.md':{'a.md':1}},getCache:path=>({path,headings:[{heading:'章节'}]}),tags:x=>x.path==='a.md'?['#AI','#ai']:[]}
 return [{folders,assets},cache]
}
test('同一文件多个专题只显示一次；外部和缺失文件不读取内容',()=>{
 const [d,c]=sample(),before=JSON.stringify(d)
 const {nodes,edges}=build(d,c)
 assert.equal(edges.filter(e=>e.kind==='归属'&&e.to==='a').length,2)
 assert.equal(nodes.get('g').type,'file');assert.equal(nodes.get('h').headings,undefined)
 assert.equal(JSON.stringify(d),before)
 assert.equal(nodes.get('f-a').near.get('f-b')[0].kind,'层级')
})
test('双向和重复引用、自链、直接来源及反向链接，排除无关文件',()=>{
 const {nodes,edges}=build(...sample(),true,true)
 assert.equal(nodes.get('a').near.get('b').length,2)
 assert.equal(edges.filter(e=>e.kind==='引用').length,4)
 for(const id of ['a','b','c','d'])assert(nodes.has(id))
 for(const id of ['e','f','p-x'])assert(!nodes.has(id))
})
test('同一标签去重，保持标题，隐藏标签不影响引用',()=>{
 const [d,c]=sample()
 assert.equal(build(d,c).nodes.get('tag:#ai').near.size,1)
 const g=build(d,c,false)
 assert(!g.nodes.has('tag:#ai'));assert.deepEqual(g.nodes.get('a').headings,['章节'])
})
test('空库、孤立节点、160 个可见节点的有限坐标',()=>{
 assert.deepEqual(layout([],[]),[])
 const rows=Array.from({length:160},(_,i)=>({id:i,near:new Map()}))
 layout(rows,rows.slice(1).map(n=>({from:0,to:n.id})))
 assert(rows.every(n=>Number.isFinite(n.x)&&Number.isFinite(n.y)))
})
test('默认仅展示知识，显式状态优先于历史专题和类型，文件资格不变',()=>{
 const [d,c]=sample()
 Object.assign(d.assets.c,{knowledge:false,kind:'知识',folders:['f-b']})
 d.assets.f.knowledge=true
 d.assets.e.folders.push('f-deleted')
 const before=JSON.stringify(d)
 const read=[]
 c.getCache=path=>{read.push(path);return {path}}
 c.tags=m=>m.path==='c.md'?['#普通资产']:[]
 const normal=build(d,c)
 assert.deepEqual(read.sort(),['a.md','b.md','f.md'])
 assert.equal(normal.edges.filter(e=>e.kind==='引用').length,2)
 for(const id of ['a','b','f','g','h'])assert(normal.nodes.has(id))
 for(const id of ['c','d','e'])assert(!normal.nodes.has(id))
 const expanded=build(d,c,true,true)
 for(const id of ['c','d'])assert.equal(expanded.nodes.get(id).ordinary,true)
 assert(!expanded.nodes.get('f-b').near.has('c'))
 assert(!expanded.nodes.has('tag:#普通资产'))
 assert(!expanded.nodes.has('e'))
 assert.deepEqual([...build(d,c).nodes.keys()],[...normal.nodes.keys()])
 assert.equal(JSON.stringify(d),before)
})
test('回形针切换保留专题范围，摘要优先，关闭后清除普通资产选中态',async()=>{
 const fs=require('node:fs')
 const graph=require('../../src/assetGraph')
 const source=fs.readFileSync(require.resolve('../../src/uiGraph'),'utf8')
 class El{
   children=[];attr={};classList={toggle(){}};ownerDocument={createElementNS:()=>new El()}
   appendChild(el){this.children.push(el);return el}
   createEl(tag,opts={}){const el=this.appendChild(new El());el.attr=opts.attr||{};el.cls=opts.cls;el.text=opts.text;return el}
   createDiv(cls){return this.createEl('div',typeof cls==='string'?{cls}:cls)}
   createSpan(opts){return this.createEl('span',opts)}
   setAttribute(k,v){this.attr[k]=v}
   hasAttribute(k){return k in this.attr}
   setText(x){this.text=x}
   toggleClass(){}
   empty(){this.children=[]}
   replaceChildren(){this.empty()}
   get descendants(){return [this,...this.children.flatMap(e=>e.descendants)]}
 }
 const mod={}
 new Function('require','module','ResizeObserver',source)(id=>id==='obsidian'?{setIcon(){},getAllTags:()=>[]}:graph,mod,class{observe(){}})
 const [data,cache]=sample()
 data.assets.c.summary='来自资产摘要'
 const before=JSON.stringify(data)
 const wrap=new El()
 const v={p:{store:{db:{data},name:id=>id},app:{metadataCache:{...cache,on(){}}}},wrap,
   md:{register(){},registerEvent(){}},title:()=>new El(),head:{querySelector:()=>new El()}}
 const find=(attr,val)=>wrap.descendants.find(n=>n.attr[attr]===val)
 mod.exports.render(v)
 const toggle=find('aria-label','显示直接关联的普通资产')
 const scope=find('aria-label','选择专题')
 scope.value='f-a';scope.onchange()
 assert.equal(toggle.attr['aria-pressed'],'false')
 assert(!find('data-id','c'))
 await toggle.onclick()
 assert.equal(toggle.attr['aria-pressed'],'true')
 find('data-id','c').onkeydown({key:'Enter',preventDefault(){}})
 assert.equal(wrap.descendants.find(n=>n.cls==='kg-excerpt').text,'来自资产摘要')
 assert.equal(v.graphState.scope,'f-a')
 await toggle.onclick()
 assert.equal(v.graphState.id,null)
 assert(!find('data-id','c'))
 assert.equal(JSON.stringify(data),before)
})
