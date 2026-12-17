const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http'),os=require('node:os')
const exec=require('node:util').promisify(require('node:child_process').execFile)
const src=path.join(__dirname,'../../src/actionsProvider.js')
async function setup(t){
  const base=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'pos-provider-')))
  t.after(()=>fs.rm(base,{recursive:true,force:true}))
  await fs.mkdir(path.join(base,'全部资产'))
  const mock=id=>{
    if(id==='./actionsRules')return 'RULE'
    if(id==='obsidian')return {PluginSettingTab:class{}}
    if(id==='electron')return {remote:{app:{getPath:()=>base},safeStorage:{
      isEncryptionAvailable:()=>true,
      encryptString:s=>Buffer.from(s).reverse(),
      decryptString:b=>b.reverse().toString()
    }}}
    return require(id)
  }
  const out={}
  new Function('require','exports',(await fs.readFile(src,'utf8'))+';exports.excerpt=excerpt;exports.validate=validate;exports.endpoint=endpoint')(mock,out)
  const plugin={base,addSettingTab(){}}
  out.install(plugin)
  return {base,provider:plugin.provider,...out}
}
const req={asset:{path:'全部资产/demo.md',folders:['f-ai','p-shop']},mode:'assets',topics:[{id:'f-ai',name:'人工智能'}]}
test('local encrypted settings, no automatic network call, invalid endpoints',async t=>{
  const {provider,base,endpoint}=await setup(t)
  await assert.rejects(provider.ready(),/配置/)
  const c={base:'https://example.com',model:'stub',key:'dummy-test-token'}
  await provider.save(c)
  assert.equal(await provider.ready(),true)
  assert.deepEqual(await provider.config(),c)
  const configFile=path.join(base,(await fs.readdir(base)).find(f=>f.endsWith('.enc')))
  assert.ok(!(await fs.readFile(configFile)).includes(c.key))
  assert.equal((await fs.stat(configFile)).mode&0o777,0o600)
  await provider.clear()
  await assert.rejects(provider.ready(),/配置/)
  assert.equal(endpoint(c.base).pathname,'/v1/chat/completions')
  assert.equal(endpoint(c.base+'/api/v1/chat/completions/').pathname,'/api/v1/chat/completions')
  for(const u of ['http://example.com','https://user:pass@example.com','https://example.com?key=test'])assert.throws(()=>endpoint(u))
})
test('loopback simulation, request data minimisation, abort, failure',async t=>{
  const {base,provider}=await setup(t)
  let calls=[],status=200
  const server=http.createServer(async(r,res)=>{
    const chunks=[]
    for await(const chunk of r)chunks.push(chunk)
    calls.push([r.url,JSON.parse(Buffer.concat(chunks).toString()),r.headers.authorization])
    res.writeHead(status)
    const content=JSON.stringify({confidence:'high',name:'笔记.md',summary:'神经网络的结构',topics:['f-ai'],extra:1})
    res.end(JSON.stringify({choices:[{message:{content}}]}))
  })
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
  t.after(()=>{server.closeAllConnections();server.close()})
  provider.config=async()=>({base:'http://127.0.0.1:'+server.address().port,model:'stub',key:'dummy'})
  await fs.writeFile(path.join(base,req.asset.path),'---\nsecret: never\n---\n正文 /Users/test/foo API_KEY=sample '+ '文'.repeat(4000))
  await provider.ready()
  await assert.rejects(provider.analyze({...req,signal:AbortSignal.abort()}),{name:'AbortError'})
  await assert.rejects(provider.analyze({...req,asset:{...req.asset,external:true}}),/库内/)
  assert.equal(calls.length,0)
  assert.deepEqual(await provider.analyze(req),{confidence:'high',name:'笔记.md',summary:'神经网络的结构',topics:['f-ai']})
  const [url,body,auth]=calls[0]
  assert.equal(url,'/v1/chat/completions')
  assert.equal(auth,'Bearer dummy')
  assert.match(body.messages[0].content,/^RULE/)
  assert.doesNotMatch(body.messages[1].content,/p-shop|never|sample|Users/)
  assert.ok(JSON.parse(body.messages[1].content).excerpt.length<=2000)
  const second=await provider.analyze({...req,mode:'knowledge',asset:{...req.asset,summary:'已有摘要'}})
  assert.equal(second.summary,undefined)
  assert.doesNotMatch(calls[1][1].messages[1].content,/正文/)
  status=401
  await assert.rejects(provider.analyze(req),/HTTP 401/)
})
test('model output validation',async t=>{
  const {validate}=await setup(t)
  for(const name of ['../demo.md','demo.pdf','demo.md','x:y.md'])assert.equal(validate({confidence:'low',name},req,true).name,undefined)
  assert.throws(()=>validate({confidence:'high',topics:['p-other']},req,true))
  assert.throws(()=>validate({},req,true))
})
test('document excerpts',async t=>{
  const {base,excerpt}=await setup(t)
  const asset={path:'全部资产/测试.docx'}
  await exec('/usr/bin/python3',['-I','-c','import sys, zipfile; zipfile.ZipFile(sys.argv[1],"w").writestr("word/document.xml","<p><t>示例文本</t></p>")',path.join(base,asset.path)])
  assert.equal(await excerpt(base,asset),'示例文本')
  const target=path.join(base,req.asset.path)
  await fs.symlink(path.join(base,asset.path),target)
  await assert.rejects(excerpt(base,req.asset),/入口/)
  if(process.platform==='darwin'){
    const pdf={path:'全部资产/测试.pdf'}
    const r=await exec('/usr/sbin/cupsfilter',['-m','application/pdf',src],{encoding:'buffer'})
    await fs.writeFile(path.join(base,pdf.path),r.stdout)
    assert.match(await excerpt(base,pdf),/strict/)
  }
})
