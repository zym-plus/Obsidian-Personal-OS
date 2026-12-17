const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs')
const mod={exports:{}}
new Function('module','require',fs.readFileSync(require.resolve('../src/ui.js'),'utf8'))(mod,()=>({ItemView:class{},setIcon(){}}))
class El{
 constructor(id){this.dataset={id}}
 createEl(){return new El()}
 createDiv(){return new El()}
 createSpan(){return new El()}
 empty(){}
 addClass(){}
 setAttribute(k,v){this[k]=v}
 toggleClass(k,v){this[k]=v}
 querySelector(){return null}
 querySelectorAll(){return this.rows||[]}
}
function sidebar(){
 let route={}
 const side=new mod.exports.Side(null,{current:()=>route,assets:id=>go('assets',id||'all'),store:{drop(){},renderTree(root){root.rows=[new El('f-ai'),new El('f-math')]}}})
 function go(page,id){route={page,id};side.highlight()}
 side.contentEl=new El();side.render()
 return {side,go}
}
test('知识专题、图谱、原文及返回均不展开资产',()=>{
 const {side,go}=sidebar()
 for(const [page,id] of [['today'],['assets','f-ai'],['assets'],['assets','f-ai'],['graph'],['assets','f-math']]){
   go(page,id);side.tree()
   assert.equal(side.sub.hidden,true)
   assert.equal(side.nav.assets.selected,false)
   assert.deepEqual(side.root.rows.map(x=>x['is-active']),[id==='f-ai',id==='f-math'])
 }
})
test('保留展开状态，手动折叠后刷新与专题切换不反弹',async()=>{
 const {side,go}=sidebar()
 await side.nav.assets.onclick()
 for(const id of ['recent','loose','all']){
   await side.nav[id].onclick();assert.equal(side.nav[id].selected,true)
   assert.equal(side.sub.hidden,false)
 }
 go('assets','f-ai');assert.equal(side.sub.hidden,false);assert.equal(side.nav.assets.selected,false)
 await side.nav.assets.onclick();await side.nav.assets.onclick()
 side.tree();assert.equal(side.sub.hidden,true)
 go('assets','f-math');go('assets');assert.equal(side.sub.hidden,true)
 await side.nav.assets.onclick();assert.equal(side.nav.assets['aria-expanded'],'true')
})
