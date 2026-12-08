# dsh-flashcards

DeepSeek Harness 的闪卡插件：把当前对话或一份文档变成可滑动的记忆卡片，在右侧栏浏览、翻面、标记，并记住上次看到哪。

## 怎么用

1. 在对话里说一句，例如：

   > 把刚才这段对话做成 8 张闪卡，调用 flashcards 工具保存。一张卡只放一个回忆点：正面是问题或术语，背面是一两句话的答案；尽量附一句原文摘录。

   模型会生成卡片并调用 `flashcards` 工具；插件只做校验、存储和播放，不额外调用模型。也可以让它从工作区里的某份文档出卡（把文件路径作为 `source`）。

2. 打开右侧栏（会话右上角的展开按钮），选择「闪卡」标签；如果右侧栏已经打开，从标签菜单里选「闪卡」。
3. 点一组卡开始浏览：点卡片翻面，左右滑切换，翻面后用「没记住 / 记住了」标记；顶部可以打乱、只看没记住，结束时只重做错卡。桌面键盘：`←`/`→` 切换，空格翻面，`1` 没记住，`2` 记住了，`Esc` 关闭。

> 工具列表在会话开始时装配。插件安装前就已经打开的会话看不到 `flashcards` 工具；**开一个新会话**再用上面的提示词。右侧栏的「闪卡」标签不受影响，随时可用。

## 设计边界

- **生成在模型侧，播放在插件侧。** 插件没有隐藏的模型请求；如果当前会话没有可用的模型，工具调用会失败，而不是编造卡片。
- **只做练习，不做间隔重复。** 标记只有 known / again；没有到期队列、FSRS 或复习日志。把闪卡当“三分钟过一遍”的工具，不是 Anki 替代品。
- **卡组是全局的，不是某个会话的。** 右侧栏的 tab 属于当前会话，但卡组库属于整个 DSH profile；在一个对话里生成，换一个对话也能继续看。
- **数据只在本机。** `<DSH_HOME>/dsh-flashcards.json`（默认 `~/.dsh/dsh-flashcards.json`），原子写；停用插件后面板不再加载，数据保留。删除卡组可以在列表里做。HTTP 路由只注册在本机 Web 服务上，与内置 `dsh-scripts` 同构：写请求要求同源 + `x-dsh-flashcards-write: 1`，读接口没有额外鉴权（DSH Web 页本身有登录）；同机的其他进程可以读取卡组内容，这不是多用户隔离。
- **播放器是 body portal，不是 iframe。** 它需要盖住右侧栏的全屏/浮窗面板（z-index 40/60），所以用 `react-dom` 的 `createPortal` 挂到 `<body>`；没有 ReactDOM 的 shell 会退回 `shell.overlay` 内渲染（此时可能被全屏右侧栏盖住）。
- **卡片由模型写。** 插件校验结构：1–30 张、正面 ≤200 字、背面 ≤600 字、重复正面拒绝；不校验“引文是否支持答案”。`quote` 是模型自愿附上的原文摘录，显示在背面，便于抽查；没有强制逐字校验。
- **不是 civil 的最终实现。** 这是孵化件：deck / card / mark 的形状按 civil 的设计保留；迁回 civil 时把 JSON 存储换成 Postgres/API，播放器的交互和文案可以继续用。

## 开发

没有构建步骤，客户端是 DSH 的模块表格式（`window.__ModuleLoader__.load`），宿主只依赖 Node 内置模块。

```sh
node --check index.js
node --check lib/model.js
node --check lib/store.js
node --check client.js
node --test
```

安装（由 DSH 的插件管理执行）：

```sh
dsh plugin --profile desktop add link:$PWD
```

或在 DSH 的 Plugins 页面用「Add plugin」选择这个目录。
