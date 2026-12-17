<p align="center">
  <a href="https://cdn.jsdelivr.net/gh/zym-plus/Obsidian-Personal-OS@1fd9a31/assets/demo.mp4"><img src="assets/cover.jpg" width="100%" alt="Obsidian Personal OS · 点击观看 32 秒产品短片"></a>
</p>

<p align="center">
  <strong>以知识为核心的个人操作系统</strong><br>
  把学过的东西用到手头的事里，再把实践中的发现写回笔记。
</p>

<p align="center">
  <a href="https://cdn.jsdelivr.net/gh/zym-plus/Obsidian-Personal-OS@1fd9a31/assets/demo.mp4"><b>▶ 观看短片</b></a>　 · 　
  <a href="#一篇笔记的三次使用">使用场景</a>　 · 　
  <a href="#快速安装">快速安装</a>　 · 　
  <a href="#ai-整理">AI 整理</a>　 · 　
  <a href="#技术手册">技术手册</a>
</p>

<p align="center"><sub>macOS　 /　 Obsidian 1.10.0+　 /　 中文界面　 /　 本地 Markdown</sub></p>

**Obsidian Personal OS** 把个人知识库和日常管理放在一起。资料可以同时关联多个专题和项目，今天要做的事可以直接引用项目任务。无论是学一门课、筹备一次分享，还是做长期研究，你都能从同一篇笔记出发。

## 一篇笔记的三次使用

**模型读到「它」时，怎么知道该关注前面的哪个词？**

下周的读书会上，你要给第一次接触神经网络的人讲明白这个问题。几个月前写的「注意力机制」笔记，现在派上了用场。

### 01　找回当时的理解

打开**知识图谱**，点「注意力机制」。顺着双链，你能回到「词向量」和「向量点积」，也能找到后来引用过这篇笔记的「Transformer」。

![从知识图谱的直接关联回到注意力机制笔记，查看它引用的两个概念](assets/connections.jpg)

**资产收齐资料，知识留下值得反复使用的内容。** 读书会签到表和论文摘录都可以保存在资产里。只有摘录值得放进「人工智能」专题。你可以自己挑选，也可以让 [AI 整理](#ai-整理)帮忙改名、写一句摘要、建议归类。

### 02　拿它解决眼前的问题

把「注意力机制」关联到「神经网络读书会」项目。备课时从项目打开，平时从专题打开，编辑的始终是同一份文件。

你决定把抽象的解释画出来。在「今日任务」里点 **引用**，选中项目中的「绘制注意力机制示意图」。

![在今天的清单中完成示意图，读书会的项目进度随之从 25% 更新到 50%](assets/sync.gif)

在「今日」勾选完成，项目进度同步更新。第二天回看日记，仍能看到当时的完成情况。

### 03　把实践中的发现写回去

读书会结束后，你在日记里写下「从一句具体的话开始，比从公式开始更清楚」。周末打开**日历 → 周**，回看当时的工作记录和复盘。

![从周回顾里找回讲解心得，再把例句写进原来的注意力机制笔记](assets/review.jpg)

打开原来的笔记，亲手补上这个讲解示例。

> **猫跳上窗台，它在晒太阳。**<br>
> 先问大家「它」指谁，再画出词与词之间的连线。

下次准备课程时，这篇笔记里既有概念和出处，也有你亲自试过的讲法。

<p align="center"><sub>短片采用虚构示例，AI 整理使用模拟响应　 · 　<a href="assets/demo.mp4">短片源文件 · MP4 · 1080p</a></sub></p>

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

> [!WARNING]
> 从 Finder 拖入文件默认会**移动原件**。想保留原件，请按住 <kbd>⌥ Option</kbd> 拖入。需要留在原处的工程目录可用「添加外部入口」。

## AI 整理

整理只在你主动发起时运行。日常写作、浏览图谱、安排任务和回顾日记都可以离线完成。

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
