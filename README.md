<p align="center">
  <a href="https://cdn.jsdelivr.net/gh/zym-plus/Obsidian-Personal-OS@27cf3ce/assets/demo.mp4"><img src="assets/cover.jpg" width="100%" alt="Obsidian Personal OS · 点击观看 32 秒产品短片"></a>
</p>

<p align="center">
  <strong>在 Obsidian 里，从今天的一件事，到一周的回顾。</strong><br>
  项目进度随任务更新，资料在笔记间互相引用，日记留在本地。
</p>

<p align="center">
  <a href="https://cdn.jsdelivr.net/gh/zym-plus/Obsidian-Personal-OS@27cf3ce/assets/demo.mp4"><b>▶ 观看短片</b></a>　 · 　
  <a href="#第一次使用">功能导览</a>　 · 　
  <a href="#快速安装">快速安装</a>　 · 　
  <a href="#ai-整理">AI 整理</a>　 · 　
  <a href="#技术手册">技术手册</a>
</p>

<p align="center"><sub>macOS　 /　 Obsidian 1.10.0+　 /　 中文界面　 /　 本地 Markdown</sub></p>

## 第一次使用

这周五，你要主持一场神经网络读书会。准备一张图、几篇参考笔记，再留个问题给下次讨论。

### 01　早上，挑一件今天要做的事

新建项目「神经网络读书会」，把四件准备工作列出来。在「今日任务」旁点 **引用**，选中「绘制注意力机制示意图」。

![勾选今日任务后，神经网络读书会的进度从 25% 更新到 50%](assets/sync.gif)

画完图，在「今日」打个勾，项目就从 **1 / 4** 变成 **2 / 4**。第二天回看，昨天的勾选状态依然保留。

### 02　下午，沿着一条双链备课

把 `注意力机制.md` 关联到读书会项目，再右键点击「人工智能」专题，选择 **关联已有资产**。两个入口打开同一份笔记。

![知识图谱高亮注意力机制的直接关联，资产列表展开一句话摘要](assets/connections.jpg)

在笔记里写下 `[[向量点积]]` 和 `[[词向量]]`。打开知识图谱，点「注意力机制」查看它引用了什么，又被谁引用。普通附件默认隐藏，点回形针即可查看。回到资产列表，打开摘要视图就能快速挑选讲义。

> [!WARNING]
> 从 Finder 拖入文件默认会**移动原件**。想保留原件，请按住 <kbd>⌥ Option</kbd> 拖入。需要留在原处的工程目录可用「添加外部入口」。

### 03　周末，把这周连起来看

在「工作记录」记下你画图的过程，在「复盘」留下一句心得。打开「日历」，从单日切到 **周**，任务、记录和复盘会按日期排好。也可以查看整月，或自行选择区间。

![从日历选择一周，在日历回顾中查看每天的任务、工作记录与复盘](assets/review.jpg)

<p align="center"><sub>演示使用虚构资料　 · 　<a href="assets/demo.mp4">短片源文件 · MP4 · 1080p</a></sub></p>

## 快速安装

准备好 **macOS、Obsidian 1.10.0+、Node.js 22+** 和可用的 `/usr/bin/python3`。日常使用无需配置 AI。

1. [下载源码 ZIP](https://github.com/zym-plus/Obsidian-Personal-OS/archive/refs/heads/main.zip)，解压后在终端进入包含 `install.js` 的目录。
2. 运行下面的命令。请在源码仓库外选择一个**尚不存在**的安装目录，并确保父目录已存在。

   ~~~sh
   node install.js "$HOME/Documents/Personal OS"
   ~~~

3. 在 Obsidian 选择「打开本地仓库」，打开新目录里的 **`Obsidian Vault`**。检查来源后信任该库，并在「设置 → 第三方插件」确认已启用 **Personal OS**。

> [!TIP]
> 插件默认打开「今日」。按 <kbd>⌘</kbd> + <kbd>P</kbd>，搜索 `Personal OS`，可以随时回到工作台。

## AI 整理

在「设置 → Personal OS」填写兼容 OpenAI Chat Completions 的中转站地址（如 `https://example.com/v1`）、模型和 API 密钥，点击「保存」。配置加密保存在本机。

| 入口 | 处理范围 |
| --- | --- |
| **整理资产** | 检查重复文件、简化文件名、生成一句话摘要，挑选值得进入知识库的资料。 |
| **整理知识** | 仅在已有知识里整理文件名、摘要和专题归属。 |

先右键一份不含敏感信息的样本，选择 **整理此文件**。批量操作时，用 <kbd>⌘</kbd> 多选或 <kbd>Shift</kbd> 连选，再点清单图标。没有勾选文件时，请先核对图标提示的范围。

> [!IMPORTANT]
> 主动整理时，插件会向中转站发送文件名、已有摘要、专题信息及可提取的正文片段。服务可能计费。部分变更会自动应用，取消只停止后续处理。

<details>
<summary><strong>哪些操作要确认？如何查看变更？</strong></summary>

- 新建专题、移出知识、替换手写摘要或判断不确定的修改，需要勾选确认。
- 整理资产会尝试把外部文件迁入库内。超过 50 MB 的外部文件先询问。迁入或合并成功后，原件或重复文件可能移至废纸篓。
- 整理结束后，简报会列出改名前后的文件名和归属变化。在本次启动期间，也可从命令面板选择「查看上次整理结果」。

</details>

## 技术手册

请保留安装目录中并列的 `Obsidian Vault` 和 `开发源码` 及其原名。快照与 AI 整理需要这套目录结构。

<details>
<summary><strong>数据位置与快照恢复</strong></summary>

日记、项目和附件分别存放在 `每日记录/`、`项目管理/` 和 `全部资产/`。备份整个库时请包含 `系统/`，其中的资产索引记录文件归属和摘要。

插件每天尝试创建本地快照。也可以从命令面板执行「创建本地快照」。在安装目录中依次列出、校验和恢复最近的版本。

```sh
/usr/bin/python3 开发源码/backup.py list
/usr/bin/python3 开发源码/backup.py verify latest
/usr/bin/python3 开发源码/backup.py restore latest
```

恢复结果写入独立的 `恢复副本/`，现有库保持原样。快照与原库在同一磁盘，不含外部入口指向的原件。请另做异盘备份，避免将个人库、索引、日志或快照提交到公开仓库。

</details>

<details>
<summary><strong>用 Codex 提交整理建议</strong></summary>

在安装目录中，`开发源码/skills/personal-os/SKILL.md` 提供整理规则。仅在明确要求整理资料时使用。Codex 可直接生成请求，无需配置插件中转站。提交前先核对上一批结果，避免覆盖待处理请求。

1. 从 `Obsidian Vault/系统/资产索引.json` 读取资产 ID。把下方的 `a-ID` 换成实际值，在安装目录获取文件版本。

   ```sh
   node -e '
     const a = require("./Obsidian Vault/系统/资产索引.json").assets[process.argv[1]]
     console.log(require("./开发源码/assetOrganize").version(a))
   ' a-ID
   ```

2. 替换示例中的 ID、版本和摘要，保存到库内的 `系统/操作请求.json`。`assets` 处理资产，`knowledge` 仅处理已有知识。

   ```json
   [
     {
       "op": "organize",
       "args": [
         "assets",
         "a-ID",
         "替换为实际版本",
         { "confidence": "high", "summary": "读书会第二章讨论提纲。" }
       ]
     }
   ]
   ```

3. 在命令面板选择「执行 AI 操作请求」，核对每项修改后确认。插件会创建快照。查看 `系统/操作结果.json` 核对实际变化，失败时先检查已完成的项目。

</details>

<details>
<summary><strong>构建与测试</strong></summary>

在源码仓库根目录运行以下命令。构建使用 Node.js 内置模块，无需安装 npm 依赖。

```sh
node src/build.js
node --test test/*.test.js test/*/*.test.js
```

产物位于 `dist/personal-os/`。测试在 macOS 上运行，使用临时文件和模拟响应。独立安装时，`install.js` 会自行从源码构建插件并新建 Obsidian 库。

</details>
