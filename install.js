'use strict'
const fs = require('node:fs')
const path = require('node:path')
const {execFileSync} = require('node:child_process')

function install(target) {
  if (!target || process.argv.length !== 3) throw Error('用法：node install.js "新目录"')
  const root = path.resolve(target)
  const relative = path.relative(fs.realpathSync(__dirname), path.join(fs.realpathSync(path.dirname(root)), path.basename(root)))
  if (!relative.startsWith('..'+path.sep)) throw Error('请选择源码仓库以外的新目录')
  if (fs.existsSync(root)) throw Error('目标已存在，请指定新目录')
  const vault = path.join(root, 'Obsidian Vault')
  const src = path.join(root, '开发源码')
  fs.mkdirSync(root, {mode:0o700})
  fs.cpSync(path.join(__dirname,'src'), src, {
    recursive:true, errorOnExist:true, force:false,
    filter: file => {
      const item = fs.lstatSync(file)
      if (item.isSymbolicLink()) throw Error('源码目录含符号链接，安装已停止')
      return item.isDirectory() ? !['.git','node_modules','__pycache__'].includes(path.basename(file)) :
        item.isFile() && /\.(js|py|md|css|json)$/.test(file)
    }
  })
  execFileSync(process.execPath, [path.join(src, 'build.js')], {stdio:'inherit'})
  for (const name of ['每日记录','项目管理','全部资产','系统']) fs.mkdirSync(path.join(vault,name))
  function config(name, value) {
    fs.writeFileSync(path.join(vault,'.obsidian',name+'.json'),JSON.stringify(value,null,2)+'\n',{flag:'wx'})
  }
  config('community-plugins',['personal-os'])
  config('app',{showUnsupportedFiles:true,alwaysUpdateLinks:true,newFileLocation:'folder',
    newFileFolderPath:'全部资产',attachmentFolderPath:'全部资产',showInlineTitle:false,
    trashOption:'system',promptDelete:true,propertiesInDocument:'hidden'})
  fs.writeFileSync(path.join(vault,'长期规划.md'),'# 长期规划\n\n',{flag:'wx'})
  fs.copyFileSync(path.join(__dirname,'README.md'),path.join(root,'使用说明.md'))
  const media = path.join(root, 'assets')
  fs.mkdirSync(media)
  for (const file of ['cover.jpg','sync.gif','connections.jpg','review.jpg','demo.mp4']) {
    fs.copyFileSync(path.join(__dirname,'assets',file),path.join(media,file))
  }
  console.log('请在 Obsidian 中打开 '+vault)
}

try { install(process.argv[2]) }
catch (error) { console.error(error.message); process.exitCode=1 }
