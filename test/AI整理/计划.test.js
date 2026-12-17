const {test}=require('node:test'),assert=require('node:assert/strict')
const {plan,known}=require('../../src/assetPlan')
const folders={'f-root':{},'f-child':{parent:'f-root'},'p-proj':{}}
const paper={path:'全部资产/01.md',folders:['p-proj']},r={confidence:'high',topics:['f-root','f-child']}
test('已有项目仅新增最具体专题',()=>{
 assert.deepEqual(plan(paper,r,folders,'assets').patch,{mode:'assets',knowledge:true,topics:['f-child']})
 assert.equal(known(paper),false)
 assert.throws(()=>plan(paper,r,folders,'knowledge'))
 assert.throws(()=>plan(paper,{...r,topics:['p-proj']},folders,'assets'))
})
test('保护手写、明确排除、低置信度、移出知识与新专题',()=>{
 for(const [a,x] of [[{...paper,summaryManual:true,summary:'旧'},{summary:'新'}],[{...paper,knowledge:false},r],[paper,{...r,confidence:'low'}],[{...paper,knowledge:true},{knowledge:false}],[paper,{newTopic:'新增'}]]){
  assert.ok(plan(a,{confidence:'high',...x},folders,'assets').pending.length)
 }
})
