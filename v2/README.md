# Markline v2

零依赖的时间线组件。纯 ESM + 原生 DOM + CSS 变量，**没有 npm 依赖**，不引用仓库里 v1 的任何文件。

相对 v1 的新能力：

1. **组内行装箱** —— 用最少的行数放下一组事件，纵向空间不再一条一行地浪费
2. **横向缩放** —— Ctrl/⌘ + 滚轮、角落控件、触屏双指捏合；缩放时会重新装箱
3. **全文详情** —— 悬停 tooltip、点击弹窗，条目与子事件都支持
4. **视觉重设计** —— 组头横条（吸左）、4 套主题、相邻组背景交替且可在 markdown 里指定

## 快速开始

### 独立页面

```html
<link rel="stylesheet" href="./src/themes.css">
<link rel="stylesheet" href="./src/markline.css">

<div id="life" style="width:100%;height:100vh"></div>

<script type="module">
  import { createTimeline } from "./src/index.js";

  const markdown = await (await fetch("./sample.md")).text();
  const tl = createTimeline(document.getElementById("life"), { markdown });
</script>
```

### 嵌入到已有页面

同样是「引两个 CSS + 一个 ESM」。组件把所有样式作用域在 `.markline` 下、不写任何全局变量，
宿主页面自己的 jQuery / 样式不会和它互相干扰：

```html
<link rel="stylesheet" href="https://your.cdn/markline/themes.css">
<link rel="stylesheet" href="https://your.cdn/markline/markline.css">

<div id="timeline" style="height:480px"></div>

<script type="module">
  import { createTimeline } from "https://your.cdn/markline/src/index.js";
  createTimeline(document.getElementById("timeline"), { markdown });
</script>
```

容器需要有确定的高度（组件撑满容器）。`createTimeline` 会往容器里写 DOM，重复调用前先 `tl.destroy()`。

## Markdown 语法

与 v1 向下兼容，另加两个扩展（`theme` 与组颜色）。

```markdown
# 我的人生

- theme: paper          # ink | paper | ocean | sunset | <自定义 css 的 url>
- age: show             # 年份轴后显示年龄（= 年份 - 起始年份）
- year-length: 100      # 初始每像素年宽（px/年），默认 100
- mention: https://github.com/{@mention}

## 教育经历 {#c8daf0}            # {#bg} 或 {#bg,#fg}
- 1998~2002 就读于 XX小学
  - 1999/05 全市数学竞赛一等奖    # 缩进 = 子事件，叠在父条内
- 2003~2006 XX中学
## 工作经历 {#f5e6d3,#7a4a20}
- 2016~ A公司                   # 开放区间，画到现在
- 2022/03/01 精确到日
```

**日期记号**

| 写法 | 含义 |
|---|---|
| `2014` | 整年（起点 1/1，终点次年 1/1） |
| `2014/06` | 整月 |
| `2014/06/28` | 具体一天（终点与起点同一时刻） |
| `2000~2001` | 区间 |
| `2000~` | 开放区间，终点 = 现在 |
| `2000`（无 `~`） | 单条目按整年处理 |

**行内格式**：`**粗体**`、`*斜体*`、`~~删除~~`、`` `代码` ``、`[文字](url)`、`![alt](img)`、`@mention`、`#标签`。

**组颜色**：标题尾缀 `{#bg}` 或 `{#bg,#fg}`（3/6/8 位 hex）。非法值直接忽略、回退交替色。
不指定时相邻组自动交替底色；指定后以作者为准（相邻同色也允许）。

## 交互

| 操作 | 效果 |
|---|---|
| Ctrl/⌘ + 滚轮 | 以光标为锚点缩放时间轴 |
| `−` / `+` / `fit` | 缩小 / 放大 / 一键铺满视口 |
| 拖拽 | 平移（横向 + 纵向） |
| 普通滚轮 | 原生纵向滚动 |
| 双指捏合 | 触屏缩放（单指仍是原生平移） |
| 悬停条目 / 子事件 | 80ms 后出 tooltip 看全文 |
| 点击条目 / 子事件 | 弹窗看全文；子事件会带上所属条目 |
| 点击名字里的链接 | 直接跳转，不触发弹窗 |

拖拽位移超过 4px 判定为平移，不会误触弹窗。缩到很小时标签会隐藏（tooltip 仍是看全文的入口）。

## API

```js
import { createTimeline } from "./src/index.js";

const tl = createTimeline(container, {
  markdown,        // 二选一：markdown 文本
  data             // 或：已经组好的数据模型（见下）
});

tl.getZoom();      // -> 1 表示 year-length 的基准倍率
tl.setZoom(1.5);   // 设成 1.5 倍
tl.zoomBy(0.8);    // 相对当前再乘 0.8
tl.zoomToFit();    // 按视口宽度反推比例，并回到时间轴起点
tl.setTheme("paper");   // 内置主题名
tl.setTheme("https://…/my.css");  // 或自定义变量表的 url
tl.destroy();      // 摘掉事件、清空容器

tl.model;          // 解析后的数据模型
tl.element;        // 根 .markline 元素
```

`{ data }` 用的模型就是 `parse()` 的输出形状（也可自己拼）：

```js
{
  title: "我的人生",                 // 行内 markdown
  meta: { theme: "paper", "year-length": 100 },
  groups: [{
    name: "教育经历", nameText: "教育经历",
    bg: "#c8daf0", fg: "#036",      // 可选
    lines: [{
      date: "1998~2002",
      dateStart: new Date(1998, 0, 1),
      dateEnd: new Date(2002, 0, 1),
      name: "XX小学", nameText: "XX小学",
      events: [{ date, dateStart, dateEnd, name, nameText }]
    }]
  }]
}
```

`dateStart` / `dateEnd` 接受 `Date` 或任何 `new Date()` 认得的值；`name` 是行内 markdown 渲染后的 HTML，
`nameText` 是纯文本（tooltip/弹窗里用 `name`，无障碍/搜索用 `nameText`）。`createTimeline` 会自己算出
时间域（`firstYear` / `lastYear` / `origin`）。

`parse` / `finalize` 以及 `scale.js` 里的纯函数（`packIntervals`、`lineFootprint` 等）也从入口导出，
方便单测或自定义渲染层。

## 主题

四个内置主题，`- theme: …` 或 `tl.setTheme()` 切换：

| 名字 | 风格 |
|---|---|
| `ink` | 深色墨水（默认）：炭黑底、雾灰字、青金 accent |
| `paper` | 浅色纸感：米白底、墨字、赭石 accent |
| `ocean` | 深蓝调：午夜蓝底、浅蓝字、青色 accent |
| `sunset` | 暖浅调：奶油底、暖棕字、珊瑚 accent |

所有颜色字面量只存在于 [`src/themes.css`](src/themes.css)，布局样式一律走 `var(--…)`。
自定义主题有两种做法：

1. `- theme: https://…/my.css` —— 组件注入 `<link>`，你的 CSS 覆盖 `.markline` 上的变量；
2. 直接改 `themes.css` 加一个 `[data-theme="xxx"]` 块。

```css
.markline[data-theme="my-theme"] {
  --bg: #101014;
  --fg: #e8e8ee;
  --accent: #f0a500;
  /* … 全部变量见 themes.css 顶部 */
}
```

## 实现要点

- **装箱**：组内按 `date-start` 稳定排序后 first-fit 区间划分，行数可证最少。占位宽度
  `[条起点, 条宽 + 10 + 标签固定宽]`，标签宽只由缩放级别决定（不做 DOM 量字），所以布局可以
  纯计算、不触发 reflow。**装箱吃的是钳到 8px 之后的条宽**，否则缩小后两条 8px 的短条会视觉重叠。
- **缩放**：所有几何只依赖一个 `px_per_year`。滚轮输入 rAF 节流（一帧一次布局）；
  **手势进行中 lane 冻结**，只有条的宽窄跟手，停手 150ms 后再重装箱收尾 —— 既省掉每帧排序，
  也避免行在拖动过程中乱跳。
- **滚动同步**：单一滚动容器，年份轴 `position: sticky; top: 0`，组名 chip `position: sticky; left: 0`。
  v1 里那套 JS 写 `left: -scrollLeft` 的同步代码整个删掉了。
- **性能**：几百条 + 上千子事件是一帧一次 rAF 布局的量级（装箱 <1ms，样式写入约 5–15ms）。
  demo 里的「压力测试」按钮生成 500 条 / 2000 子事件，可以连续 Ctrl+滚轮看帧率。
  再往上（数千节点）需要手势降级或视口裁剪；万级要上 canvas / 虚拟化，不在本版范围。

## 目录

```
v2/
├ README.md          本文件
├ index.html         demo 入口
├ demo.js            demo 脚本（主题切换、压力测试）
├ sample.md          示例数据（重叠段验装箱、子事件、乱序组、{#hex} 组色）
├ check.js           纯逻辑单测（parse / scale，node 直接跑）
├ check-dom.js       build/layout 冒烟测试（自带迷你 DOM stub）
├ package.json       只为 {"type":"module"}，dependencies 为空
└ src/
  ├ index.js         createTimeline + 缩放状态 + 输入编排
  ├ parse.js         markdown -> 数据模型（theme / {#hex} 扩展）
  ├ scale.js         纯几何：calcLength / labelSlotWidth / packIntervals / niceYearStep
  ├ render.js        build() 建 DOM 一次 + layout() 重算几何
  ├ overlay.js       tooltip + <dialog>
  ├ markline.css     布局（全部作用域在 .markline 下）
  └ themes.css       4 套主题变量（唯一的颜色字面量所在地）
```

## 开发

```bash
cd v2
node check.js && node check-dom.js   # 或 npm run check
python3 -m http.server 8000          # 或 npm run demo，然后打开 http://localhost:8000/
```

`check.js` 里含手算装箱用例（`2000~2001 A` / `2000/06~2002 B` / `2003~2004 C` → 行数 2，
C 回到第 0 行）与「行数 = 最大重叠深度」的最小性断言。

## 浏览器

需要支持 ES2020 + CSS 自定义属性 + `color-mix()` + 原生 `<dialog>`：Chrome 111+、Firefox 113+、
Safari 16.4+。不支持旧版 IE。
