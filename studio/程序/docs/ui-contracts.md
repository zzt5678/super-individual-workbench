# 界面约定（样式与脚本之间的接口）

本文件写给改 `app.js / manager.js / board.js / forms.js` 等脚本的人。下面的类名、属性、CSS 变量是约定。

## 0. 长什么样

像一家设计事务所的文件，不像一个软件首页：白底、近黑的字、一条细线。**好看来自留白、对齐和字重，不来自装饰。**

- 颜色只用来说状态：一个小圆点加一个词（进行中、逾期、待验收）。主色默认就是墨色 `#1f2123`；公司在设置里选了自己的颜色，按钮和重点文字跟着变。
- 分区用标题下的一条墨线（`1px var(--ink)`），条目之间用 `--line` 细线。不套卡片；真的要圈出一块（确认单、文档卡）才用细边框。
- 不用：渐变、模糊、投影、胶囊按钮、星星和魔法棒图标、彩色底的图标块、衬线大标题、装饰插画、「AI 智能」这类字样。助手的图标是对话气泡。
- 数字用正文字体加 `tabular-nums`。没有图片的项目就不放占位图。
- 电脑（≥1081px）左边一列菜单，助手停在右边时收成一列图标；平板菜单在上面；手机在底部。
- 一页只有一个实心主按钮。同一件事不在同一页放两个入口。

## 1. 变量（只在 `src/form-core.mjs` 的 `studioFieldCSS` 里声明 `:root`）

| 组 | 变量 |
|---|---|
| 字体 | `--font-sans`（Windows 落到微软雅黑 UI / 微软雅黑 / 等线，不会落到宋体）、`--mono`。只有这一套正文字体，标题靠字重和字号区分 |
| 字重 | `--w-regular 400`、`--w-medium 500`、`--w-strong 600`、`--w-bold 700`，只有这四档 |
| 字号 | `--fs-xs 12`、`--fs-sm 13`、`--fs-base 14`、`--fs-md 15`、`--fs-lg 17`、`--fs-xl 20`、`--fs-2xl 24`、`--fs-3xl 26`；最小 12px |
| 间距 | `--s-1`…`--s-7`（4 8 12 16 24 32 48） |
| 圆角 | `--r-sm 4`、`--r-md 6`、`--r-lg 8`、`--r-xl 12`、`--r-pill`（只给开关和圆点） |
| 阴影 | `--sh-1`（没有）、`--sh-2`、`--sh-3`，只给浮在页面上面的东西（弹窗、菜单、提示条） |
| 动效 | 时长 `--t-quick 120ms`、`--t-base 200ms`、`--t-enter 260ms`；错峰 `--stagger 35ms`；缓动 `--ease-out`、`--ease-in` |
| 颜色 | `--bg --paper --wash --wash-2`、`--ink --ink-2 --dim --on-ink`、`--line --line-strong --edge`、`--accent --on-accent`，以及推导出的 `--accent-strong --accent-wash --accent-tint --accent-line --focus --accent-ring` |
| 状态 | `--ok(-strong/-wash/-line)`、`--warn(-wash/-line/-fill)`、`--danger(-wash/-line)`、`--info(-wash)`、`--plum(-wash)` |
| 其他 | `--overlay`（弹窗背景）、`--press`（触屏按下）、`--inner`（内容宽）、`--kb`（软键盘高度，默认 0）、`--nav-h`（手机底栏高度） |

**换主题色**：脚本只改根元素的 `--accent`：`document.documentElement.style.setProperty('--accent', '#3a6ea5')`。支持 `color-mix` 的浏览器会自动推出整套强调色；旧浏览器保留默认色。
设置页可先用 `accentReadable(hex)`（form-core.mjs 导出）检查对比度，`ok` 为 false 时提示“这个颜色太浅，文字会看不清”。`accentShades(hex)` 返回推导值，可用于预览。

`tests/tokens.test.mjs` 守住：颜色对比（正文 4.5、图形 3）、只有一处 `:root`、断点、最小字号、字重、悬停只在可悬停设备、时长缓动只走变量。

## 2. 断点（只有这几档）

- compact ≤380px · phone ≤720px · tablet 721–1080px · desktop 1081–1679px · wide ≥1680px
- 另有 `(min-width:721px) and (max-height:820px)`（矮屏电脑弹窗）、`(max-height:440px)`（横屏手机）。
- 悬停效果一律写在 `@media(hover:hover)` 里；触屏按下由 `:active` 给出淡色按压。

## 3. 入场动画

- 根元素有 `data-enter` 时，`.enter` 和列表行才播放入场动画。建议：首次进入某页时 `document.documentElement.dataset.enter=''`，约 600ms 后删除。普通重绘、筛选、保存后不要加，避免闪。
- 有意切换某个列表时，可在列表容器上加 `data-fresh`，只让这一块动一次。
- 列表行用内联 `style="--row:N"` 控制错峰，超过 3 不再增加延迟。
- 系统设置“减少动态效果”时全部关闭。

## 4. 弹窗 `#dlg`

- 电脑上弹窗贴近顶部（`margin-top:min(9dvh,72px)`），内容只往下长；内容区自己滚动；页面 `scrollbar-gutter:stable`。
- 手机上是底部弹层，顶部有拖手。脚本按软键盘高度设置 `--kb`：
  ```js
  visualViewport?.addEventListener('resize',()=>{const kb=Math.max(0,innerHeight-visualViewport.height-visualViewport.offsetTop);document.documentElement.style.setProperty('--kb',kb+'px')})
  ```
- **关闭动画**：关闭时给 `#dlg` 加 `.closing`，等 `animationend`（或最长 `200ms`）后再 `close()` 并移除 `.closing`。减少动效时直接 `close()`。
- **底部操作栏**：表单弹窗已有 `#form>.actions`。查看类弹窗请把按钮放进 `<div class="dlgActions">`（放在 `.dcontent` 之后），主按钮 `.mainBtn` 放最后，左侧可放 `<span class="spacer"></span>`。手机上它会贴底，并避开安全区。
- **打印**：弹窗打开时打印，只打印弹窗内容（任务书、派活单）。不想打印的元素加 `.noPrint`；只在打印时出现的加 `.printOnly`。

## 5. 提示条 `#toast` 与“已复制”

- 弹窗打开时，弹窗外面不可点。脚本在显示提示条时：如果 `#dlg[open]`，把 `#toast` 移进 `#dlg`（`dlg.append(toast)`），关闭弹窗时移回 `body`。样式已处理它在弹窗内的位置。（也可以给 `#toast` 加 `popover="manual"` 并 `showPopover()`，但这样只看得见、点不了里面的按钮。）
- 弹窗内复制成功：给按钮设 `data-copied="已复制"`，约 1.5 秒后删除；或显示一个 `<span class="copyDone">已复制</span>`（用 `hidden` 控制）。

## 6. 手机

- `.fab`：手机首页的“交代工作”悬浮按钮，只在 ≤720px 显示，位于底栏上方；弹窗打开时自动隐藏。示例：`<button class="fab" data-act="..."><svg…/>交代工作</button>`。
- 首页顺序：手机上待办（`.focusPanel`）排在技能卡（`.slSpot`）前面，已由样式完成。
- 触屏（`pointer:coarse`）上按钮最小 44px，输入框字号 16px（防止 iOS 放大）。
- 页面头部已加 `interactive-widget=resizes-content`、`color-scheme`，主按钮贴底时会随键盘上移（安卓 Chrome；iOS 需配合 `--kb`）。

## 7. 通用组件（新加的类名）

| 组件 | 结构 |
|---|---|
| 收件箱 | `.inbox` > `.inboxBulk`（批量操作行）+ `.inboxGroup`（`<h3>来源名<small>数量</small></h3>`）> `.inboxItem[data-status=new|done|ignored]` > `.inboxWhat`（一句话）、`blockquote.inboxQuote`（原话）、`.inboxMeta`（时间、人、`.conf[data-level=high|mid|low]` 把握程度）、`.inboxActions`（三个按钮：采纳 `.mainBtn` / 改一下 `.plain` / 忽略 `.ghostBtn`） |
| 设置 | `.settings` > `nav.setNav`（当前项 `aria-current`）+ `section.setSection`（`<h2>`、`<p>`说明、若干 `.setRow`：`<div><b>名称</b><small>说明</small></div>` + 控件）。密钥显示用 `.keyMask`；危险区 `.setSection.danger` + `.dangerBtn` |
| 步骤条 | `ol.steps` > `li`（当前步 `aria-current="step"`，已完成 `.done`，文字放 `<span>`） |
| 进度条 | `<div class="progress" style="--p:40" role="progressbar" aria-valuenow="40">`；`data-state=busy`（未知长度）/`done`/`error`；上方可放 `.progressLabel` |
| 空状态 | `.empty` > `svg` + `<b>标题</b>` + `<p>说明</p>` + 可选按钮 |
| 标签 | `.tag`，配色 `.accent .ok .warn .danger .info .outline`；数字角标 `.pip`（`.pip.quiet` 为灰色） |
| 文件图块 | 非图片文件不要再配随机照片：`<div class="fileTile" data-type="pdf"><svg…/></div>`，`data-type` 取 `pdf dwg dxf doc xls ppt img model zip txt other`；小号 `.fileTile.small` |
| AI 草稿 | 平台写的、老板还没确认的内容：行内 `<span class="aiDraft">草稿</span>`，整块 `<div class="aiDraftBox"><span class="aiDraft">草稿</span>…</div>` |

## 8. 员工填写页（employee.mjs）

- 识别聊天工具 / 团队通讯内置浏览器（`ticketInWebView(ua)`），顶部提示“在浏览器打开”，并隐藏下载按钮。
- 提交只在服务器回 `{received:true}` 时才显示成功；下载回单文件时只说“已开始下载”，并提示没看到就改用复制。
- 附件：一次最多 9 个，照片和其他文件可以混选。照片逐张压缩成长边 ≤1600 的 JPEG（原图 30MB 内，1MB 以内的 JPG/PNG/WebP 原样交回），每张另做一张 ≤96KB 的小预览图；其他文件原样交回，单个 ≤8MB。在线提交合计 ≤24MB，离线回单文件合计 ≤4MB。规则在 `ticketBudget(files, mode)`（`items[i]` 为 keep / shrink / file），服务端按 `attachments.mjs` 的 `UPLOAD.reply` 再查一遍。提交格式 `attachments:[{filename, base64, thumb?}]`，旧的单个 `attachment` 照收。
- 抬头：`/card` 回应带 `firm:{name, logo, accent}`，页面显示「所名 · 工作回单」、所里的标志和主色（`ticketFirm`）。老板端回单详情每个附件单独显示：图片列表用预览图，点开看原图，每个文件一个下载按钮。
- 演示（showcase）里 `preview(value, file)` 收到的 `file` 是压缩拼好的那一张（或原文件）。
- 脚本打不开时（`noscript`）显示任务和可复制的回复模板。

## 9. 老板页公共函数（shell.js / settings.js / app.js 提供，其他文件可直接调用）

调用前如果不确定文件顺序，用 `typeof X!=='undefined'` 判断一下。所有插进页面的文字仍须先过 `h()`。

| 名称 | 用法 |
|---|---|
| `navigate(route)` | 切换页面。`route` 可以是页码（0 今天、1 项目、2 设计库、3 员工、4 简报、5 方法、6 项目记录、7 日程、8 分派、9 技能库、10 技能历史、11 设置），也可以是地址（`'settings'`、`'#projects/p0'`）。每页都有自己的地址，刷新后停在原页；浏览器返回先关弹层，再回上一页，回到首页后要连按两次才会离开。 |
| `openSheet(html,{title,wide,onClose})` | 打开一个只读弹层，`html` 由调用方先转义。已有弹层时，从弹层里点开的新内容会压栈，左上角出现“返回上一层”，返回时原来的内容（含滚动位置、已填的字）原样回来。`onClose` 在这一层被关掉或被替换时调用一次。 |
| `closeSheet()` | 关闭弹层（带收起动画）。表单有没保存的内容时请用 `dismissEditor(true)`，它会留一个“继续填写”。 |
| `notice(text)` | 普通提示。弹层打开时出现在弹层里。已有带按钮的提示时走第二条提示，不会把按钮挤掉。 |
| `noticeAction(text,label,fn,{ms})` | 带一个按钮的提示（默认 8 秒），例如“撤回”“恢复”。 |
| `markCopied(button)` | 在按钮上方显示“已复制”，1.5 秒后消失；按钮不在页面上时退回 `notice('已复制')`。 |
| `copyText(text,button?)` | 复制并就地确认；浏览器不让复制时打开一个可全选的文本框。 |
| `shareText(text)` | 手机上调系统分享，电脑上复制。 |
| `pasteText()` | 读剪贴板，返回字符串；读不到返回 `''` 并提示长按粘贴。 |
| `api(path,opts)` | 访问工作台。旧写法 `api(path,payload,file)` 不变；新写法 `opts={method,body,timeout,blob,space:false,headers,raw}`。自动带上本机身份（`X-Studio-Local`）或访问密钥，默认 20 秒超时（助手起草 150 秒、备份导入诊断 600 秒）。出错时抛出的 `Error` 带 `status`、`data`、`human:true`，`message` 已经是中文说明；409 时 `data.state` 是最新记录。 |
| `Settings.register({id,title,order,render(state,ctx),onAct(act,el),load?(ctx),danger?})` | 在设置页加一个分区。`ctx={space,served,showcase,localSeat,offline,state,day}`。分区里的按钮写 `data-act="set:<id>:<动作>[:参数]"`，`onAct` 收到 `<动作>[:参数]`。`load` 在进入设置页时调用一次，可异步，结束后自动重画；抛错时分区顶部显示中文原因。`Settings.refresh(id)` 重画，`Settings.reload(id)` 重新调用 `load`。 |
| `Settings.open(id)` | 打开设置页并滚到该分区（例如「去开通助手」）。分区内容由脚本自己填写时，给占位元素加 `data-keep="<名字>"`，页面重画时就不会被冲掉（接入我自己的 AI 这样做） |
| `settingsPage()` / `spaceSheet()` | 设置页内容；示例数据与“我的设计所”的说明弹层。 |

### 重画与保留

- `draw()` 不再整页替换，而是对比新旧结构只改变化的部分：输入框里的字、焦点、展开的 `details`、已经显示的图片都保留。
- 列表项请加 `data-key="唯一编号"`（或 `id`），这样插入、删除时其余行不会被重建。不希望被比对的块加 `data-keep`。
- 入场动画只在换页时由根元素的 `data-enter` 触发，约 600ms 后移除；同一页里重画不会再闪。
- 带 `data-file` 的图片进入视口附近才读取，同一个文件只读一次；读好后加 `.loaded` 淡入。

### 表单草稿

- 可撤销的表单（`reversibleForms`）在输入后 0.6 秒存一份草稿，按空间与表单类型区分（`studio.drafts.v1`，演示页只存在本标签页）。
- 再次打开同一张表单时提示“上次没写完的内容还在 [恢复]”；保存成功后草稿删除。草稿只保留一周内最新 12 份。
- 表单里按 ⌘/Ctrl + Enter 提交；手机上单行输入框的回车键显示“下一项”，最后一项显示“完成”。可以把图片直接粘贴或拖进带附件栏的表单。
