# dsh-flashcards

[English](README.md) · [中文](README.zh-CN.md)

> 把一段对话或一份文档，变成能翻、能标、下次还能接着看的记忆卡片。

`dsh-flashcards` 在 DeepSeek Harness 右侧栏里加一个 **闪卡**标签页。你在对话里说一句「把这段做成 8 张闪卡」，模型通过 `flashcards` 工具把卡片写进来，插件负责校验、存储和播放。卡片不是插件偷偷生成的——用的就是你当前会话的模型。

从打开到开始翻只要几秒：点一组卡，翻面，标记记住没有，下次回来还停在上次那张。

![右侧栏里的闪卡面板](docs/images/cards.png)

*左边一组组卡，右边一次一张；正面是问题，背面是一两句答案。*

## 功能

- **对话或文件都能出卡。** 工具接受卡组标题和来源（source），「刚才聊的这段」和工作区里某个文件路径走同一条流程。
- **是播放器，不是表格。** 点卡片翻面，左右滑或 `←` / `→` 切换；翻面后标 **没记住** / **记住了**。顶部可以打乱、只看没记住的，结束时只重做错卡。
- **接着上次看。** 卡组记住最后一张卡，以及当时是「全部」还是「只看没记住」，重新打开是继续，而不是从头再来。
- **卡组属于 profile，不属于某个会话。** 标签页跟着当前会话，但卡组库是整个 DSH profile 共享的：在一个对话里生成，换一个对话也能继续看。
- **一张卡一个回忆点。** 提示词要求卡片原子化：正面一个问题或术语，背面一两句话，可选提示，可选一句原文摘录。
- **只在本机。** 卡组存在 DSH home 下的一个 JSON 文件里，不出这台机器。
- **中英文文案**，走 DSH 客户端的 locale 服务。

## 安装

要求 DeepSeek Harness `0.2.2-rc.5` 以上、Node.js 20 以上。

从本地仓库目录安装：

```sh
git clone https://github.com/wayblink/dsh-flashcards.git
cd dsh-flashcards
dsh plugin --profile desktop add link:$PWD
```

`--profile` 用你实际在跑的那套（App 是 `desktop`，`dsh web` 是 `web`），也可以在 App 的插件页面用 **Add plugin** 选这个目录。装完重启 DSH，然后**开一个新会话**——原因见下。

## 使用

1. 在对话里说：

   > 把刚才这段对话做成 8 张闪卡，调用 flashcards 工具保存。一张卡只放一个回忆点：正面是问题或术语，背面是一两句话的答案；能附一句原文摘录就附上。

   模型会调用 `flashcards`，插件校验后存成卡组并返回标题。

2. 打开右侧栏，选 **闪卡**标签；右侧栏已经打开的话，从标签菜单里选。
3. 点一组卡开始：点卡片翻面，`←` / `→` 切换，空格翻面，`1` 标没记住，`2` 标记住了，`Esc` 关闭。顶部可以打乱、只看没记住，结束时还能只重做错卡。

工具列表在会话开始时装配。插件安装前就已经打开的会话看不到 `flashcards` 工具，**开一个新会话**再用上面的提示词；右侧栏的标签页不受影响，随时可用。

## 配置

没有配置项，卡组从对话里生成、在面板里管理。

| 内容 | 位置 |
|---|---|
| 卡组、卡片、标记、上次进度 | `<DSH_HOME>/dsh-flashcards.json`，原子写、变更串行化 |
| HTTP 路由 | DSH Web 服务上的 `/api/dsh-flashcards/state`、`/deck`、`/action` |

`<DSH_HOME>` 默认是 `~/.dsh`。写操作走 `POST /api/dsh-flashcards/action`，要求 `content-type: application/json` 和 `x-dsh-flashcards-write: 1` 头；读接口除了 DSH Web 本身的登录之外没有额外鉴权，同机的其他进程能读到卡组内容。停用插件后面板不再加载，数据文件保留；删卡组在列表里操作。

## 工作原理

Host 侧（`index.js`）持有那份 JSON、一个原子替换的小 store、上面几条路由，以及 `flashcards` 工具；浏览器侧（`client.js`）是普通的面板模块，只负责渲染卡组和播放器，不参与生成。

校验都在 Host 做：每组 1–30 张，正面最多 200 字、背面 600 字、提示和摘录各 300 字，正面重复的直接拒绝，id 由 Host 分配。标记只有 `known` / `again` 两种，连同看到次数和时间戳一起存；卡组还记着 `lastCardId` 和当前模式，所以下次打开能接着看。

播放器用 `react-dom` 的 `createPortal` 挂到 `<body>`：它要盖住右侧栏的全屏和浮窗（z-index 40/60）。没有 `react-dom` 的 shell 会退回在 `shell.overlay` 里渲染，这种情况下可能被全屏的右侧栏盖住。

## 限制

- **只做练习，不做间隔重复。** 标记只有 `known` / `again`，没有到期队列、没有 FSRS、没有复习日志。把它当「三分钟过一遍」的工具，不是 Anki 替代品。
- **卡组是全局的。** 不按会话隔离：一个 profile 里生成的所有卡组，在每个会话的标签页里都能看到。
- **卡片由模型写。** 插件只校验结构，不校验内容真假，也不验证摘录是否真的支持答案。
- **单文件、单实例。** 两个 DSH 实例共用同一个 `<DSH_HOME>` 会写同一个文件，只跑一个。
- 这是 civil 卡组 / 卡片 / 标记模型的孵化件；迁回 civil 时把 JSON 存储换成 Postgres/API，播放器可以继续用。

## 开发

没有构建步骤：客户端是 DSH 的模块表格式（`window.__ModuleLoader__.load`），Host 只依赖 Node 内置模块。

```sh
node --check index.js
node --check lib/model.js
node --check lib/store.js
node --check client.js
node --test
```

`test/model.test.js` 覆盖卡组 / 卡片 / 标记的不变量和 store 归一化；`test/client-wiring.test.js` 检查面板的路由与渲染接线。

## 许可证

MIT —— 声明在 [`package.json`](package.json) 里。
