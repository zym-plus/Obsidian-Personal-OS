const fs=require('fs').promises,path=require('path'),os=require('os'),assert=require('assert/strict')
const Db=require('../src/assetStore')
const now=()=>performance.now()
async function test(base){
  const f='f-dl',p='p-1'
  await fs.mkdir(path.join(base,'系统'));await fs.mkdir(path.join(base,'全部资产'))
  const db=await new Db(base).init()
  const input=path.join(base,'..',path.basename(base)+'-input')
  await fs.mkdir(input)
  try{
    const source=path.join(input,'fixtures')
    const get=name=>path.join(source,name)
    await fs.mkdir(source)
    for(const ext of ['pdf','png','jpg','txt','docx','csv','pptx']){
      await fs.writeFile(get('Transformer.'+ext),'sample bytes '+ext)
    }
    const src=path.join(input,'Transformer.pdf')
    await fs.copyFile(get('Transformer.pdf'),src)
    const quarantine=async s=>{
      const onDisk=JSON.parse(await fs.readFile(db.index,'utf8'))
      assert.equal(Object.values(onDisk.assets)[0].folders[0],f)
      await fs.rename(s,path.join(input,'源回收区'))
    }
    const a=await db.importFile(src,f,quarantine)
    assert.equal(a.warning,undefined)
    await assert.rejects(fs.stat(src))
    assert.deepEqual(await fs.readFile(db.abs(a.path)),await fs.readFile(get('Transformer.pdf')))
    await db.folder('关联测试',null,p)
    await db.link(a.id,p)
    await db.link(a.id,p)
    assert.equal(db.list(p)[0],db.list(f)[0])
    assert.equal(db.list('all').length,1)
    await db.unlink(a.id,f)
    assert.equal(db.list(f).length,0)
    assert.equal(db.list(p).length,1)
    const duplicate=await db.importFile(get('Transformer.pdf'),f,quarantine)
    assert.equal(duplicate.reused,true)
    assert.equal(db.list('all').length,1)
    await fs.stat(get('Transformer.pdf'))
    console.log('PASS T07/T10 导入与校验、移动源文件到测试回收区、同一实体多关联、解除、重复内容复用')
    for(const name of await fs.readdir(source))if(!name.startsWith('.')&&!name.endsWith('.pdf')){
      const file=await db.importFile(get(name),f)
      assert.deepEqual(await fs.readFile(db.abs(file.path)),await fs.readFile(get(name)))
    }
    assert.equal(db.list(f).length,7)
    await fs.writeFile(src,'changed')
    assert.equal((await db.importFile(src)).path,'全部资产/Transformer (1).pdf')
    const first=await db.note('Résumé',p,'one'),next=await db.note('re\u0301sume\u0301',p,'two')
    assert.match(next.path,/ \(1\).md/)
    const outside=await db.external(input,f)
    assert(outside.external)
    console.log('PASS T08 七种格式逐字节回读、同名异文、大小写与 NFC/NFD 冲突、外部入口')
    await db.rename(a.id,'全部资产/新名称.pdf',(x,y)=>fs.rename(db.abs(x),db.abs(y)))
    await fs.rename(db.abs(a.path),db.abs('全部资产/Finder.pdf'))
    await db.reconcile([{path:'全部资产/Finder.pdf'}],[a.path])
    const reloaded=await new Db(base).init()
    assert.equal(reloaded.list(p)[0].path,'全部资产/Finder.pdf')
    assert.equal(reloaded.list(f)[0].id,a.id)
    await assert.rejects(db.folder('人工智能',f,'f-ai'))
    const tmp=await db.folder('测试',f)
    await db.link(first.id,tmp)
    await db.removeFolder(tmp)
    assert.equal(await fs.readFile(db.abs(first.path),'utf8'),'one')
    console.log('PASS T11/T12 编号保持、重载、外部同卷改名对账、拦截循环、移除目录保留实体')
    await fs.mkdir(path.join(input,'.obsidian'))
    await assert.rejects(db.importFile(src,f,quarantine),/其他笔记库/)
    assert.equal(await fs.readFile(src,'utf8'),'changed')
    await fs.rmdir(path.join(input,'.obsidian'))
    const copyFile=fs.copyFile
    fs.copyFile=async(from,to,flags)=>{
      await copyFile(from,to,flags)
      await fs.appendFile(to,'corrupted')
    }
    await fs.writeFile(src,'integrity-check')
    await assert.rejects(db.importFile(src,f,quarantine),/保留源文件/)
    fs.copyFile=copyFile
    assert.equal(await fs.readFile(src,'utf8'),'integrity-check')
    assert(!(await fs.readdir(db.abs('全部资产'))).some(f=>f.startsWith('.import-')))
    console.log('PASS 其他 Vault 阻止移动、注入临时文件损坏后拒绝发布且保留源文件')
    const old=fs.statfs
    fs.statfs=async()=>({bavail:0,bsize:4096})
    await fs.writeFile(src,'no-space-file')
    await assert.rejects(db.importFile(src,f,quarantine),/空间/)
    fs.statfs=old
    const save=db.save
    db.save=async()=>{throw Error('EACCES 索引写入被拒绝')}
    await assert.rejects(db.importFile(src,f,quarantine),/EACCES/)
    db.save=save
    assert.equal(await fs.readFile(src,'utf8'),'no-space-file')
    await db.reconcile([{path:'全部资产/Transformer.pdf'}])
    assert.equal(db.list('loose').length,2)
    await assert.rejects(reloaded.note('过期操作'),/更新/)
    console.log('PASS T09 注入空间不足、发布后索引写入失败，验证源保留、目标可对账、旧索引写入被拒绝')
  }finally{await fs.rm(input,{recursive:true,force:true})}
}
async function timed(n){
  const db=new Db('.')
  db.data={folders:{f:{id:'f'}},assets:{}}
  for(let i=0;i<n;i++){
    const a={id:'a'+i,path:'全部资产/测试样本 '+i+'.md',size:i%1000,folders:['f'+(i%100),'f']}
    db.data.assets[a.id]=a
  }
  const stats={}
  function measure(label,fn){
    const times=[]
    for(let i=0;i<32;i++){
      const start=now()
      fn()
      if(i>1)times.push(now()-start)
    }
    times.sort((a,b)=>a-b);stats[label]=[times[14],times[28]].map(x=>x.toFixed(3)).join('/')
  }
  measure('重建缓存',()=>db.rebuild())
  measure('展开全量目录',()=>db.list('f'))
  measure('文件名搜索末项',()=>db.search(String(n-1)))
  console.log(n+' 个模拟条目',stats,'RSS MB',(process.memoryUsage().rss/1048576).toFixed(2))
}
;(async()=>{
  console.log('Node',process.version,os.cpus()[0].model)
  const dir=await fs.mkdtemp(path.join(__dirname,'资产临时-'))
  try{await test(dir)}finally{await fs.rm(dir,{recursive:true,force:true})}
  console.log('以下为内存索引测量，不含磁盘、排序、DOM 与 Obsidian。预热 2 次，采样 30 次，P50/P95 毫秒。')
  for(const n of [1000,10000,50000])await timed(n)
})().catch(e=>{console.error(e);process.exitCode=1})
