const fs=require('fs'),path=require('path')
process.chdir(__dirname)
const dest=path.basename(__dirname)==='src'
 ?path.resolve('../dist/personal-os')
 :path.resolve('../Obsidian Vault/.obsidian/plugins/personal-os')
fs.mkdirSync(dest,{recursive:true})
const read=f=>fs.readFileSync(f,'utf8')
const mods=fs.readdirSync('.').filter(f=>/^(asset|task|main|ui|actions).*\.js$/.test(f))
const built='const factories={\n'+ '"./actionsRules":function(module){module.exports='+JSON.stringify(read('skills/personal-os/references/organize.md'))+'},\n'+mods.map(f=>JSON.stringify('./'+f.slice(0,-3))+':function(module,exports,require){\n'+read(f)+'\n}').join(',\n')+`
}
const cache=Object.create(null)
function localRequire(name){
 if(!name.startsWith('./'))return require(name)
 name=name.replace(/\\.js$/,'')
 if(!cache[name]){const m=cache[name]={exports:{}};factories[name](m,m.exports,localRequire)}
 return cache[name].exports
}
module.exports=localRequire('./main')
`
const output=built
new Function('module','require',output)
for(const [name,content] of Object.entries({'manifest.json':read('manifest.json'),'styles.css':read('styles.css').replaceAll(':is(.pos-page,.pos-side)',':is(.pos-page,.pos-side,[data-pos-doc])')+'\n'+read('assets.css')+'\n'+read('editor.css')+'\n'+read('forms.css')+'\n'+read('calendar.css')+'\n'+read('period.css')+'\n'+read('graph.css')+'\n'+read('organize.css'),'main.js':output})){
const out=path.join(dest,name);fs.writeFileSync(out+'.tmp',content);fs.renameSync(out+'.tmp',out)}
console.log(dest)
