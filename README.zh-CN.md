<h1 align="center">NBTCA Prompt</h1>

<p align="center">
  课表、考试、成绩、社团活动和 NBTCA 知识库，都在一个终端程序里。
  <br>
  由浙大宁波理工学院计算机协会 <a href="https://nbtca.space">NBTCA</a> 开发，写给本校同学。
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@nbtca/prompt"><img alt="npm" src="https://img.shields.io/npm/v/@nbtca/prompt"></a>
  <a href="https://github.com/nbtca/Prompt/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/nbtca/Prompt/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Node.js 20.12+" src="https://img.shields.io/node/v/@nbtca/prompt">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/npm/l/@nbtca/prompt"></a>
</p>

<p align="center"><a href="README.md">English</a></p>

![首页：今天和明天的课与社团活动按时间排列，下方是随校园日出日落变化的海景](.github/screenshots/home.webp)

## 安装

需要 [Node.js](https://nodejs.org) 20.12 或更高版本。

```bash
npm install --global @nbtca/prompt
nbtca
```

不想安装的话，可以直接运行 `npx @nbtca/prompt` 试用。

第一次启动时会问你用哪种语言，以及终端能不能显示 Unicode 符号。想看自己的课表，打开「课表」标签页，用校园账号登录就行。

## 能做什么

**随时知道该去哪儿**。首页把今天剩下的课和社团活动按时间排在一起，再列出明天的安排。在 shell 里运行 `nbtca today` 能看到同样的内容，`nbtca prompt` 还能把正在上的课放进命令提示符。

![完整周课表，每门课是一个色块，今天高亮显示](.github/screenshots/week.webp)

**查课表、考试和成绩**。「课表」标签页可以按列表或完整周表看课，按 `w` 翻看其他周。按 `a` 查个人考试安排，按 `c` 查成绩。上次查看之后新出的成绩会显示成 `▒▒▒ new`，打开之后才会显示分数。其他功能按 `m` 打开：把课表导出成 `.ics`，任何日历应用都能导入；快到期末时看学期回顾；还有年度回顾，它把这一年里的各个学期合在一起统计，也可以直接运行 `nbtca recap` 打开。

**跟上社团动态**。「活动」标签页列出近 30 天的活动，并倒数到下一场。窗口够宽时，旁边会显示选中活动的详情。按 `s` 搜索，按 `p` 看历史活动，按 `a` 看近一年的活跃度。按 `c` 订阅 `webcal://ical.nbtca.space`，之后日历应用会自动更新社团日程。

![活动页：近期安排、选中活动的详情，以及过去一年的星图](.github/screenshots/events.webp)

**读知识库**。「文档」标签页能阅读社团的各类指南，排版照顾到中英文混排的长文，每个代码块都标明适用的系统。读过的页面可以离线查看，连不上 GitHub 时也能用。

![文档阅读器：正文居中，代码块标明系统](.github/screenshots/reader.webp)

**什么都能搜**。在任意标签页按 `/`，可以同时搜索活动、文档和你的课程。支持拼音首字母，输入 `gdsx` 就能找到「高等数学」。按 `Ctrl+O` 回到搜索前的位置。

**上课前提醒你**。`nbtca remind` 会一直运行，在每节课和每场社团活动开始前 10 分钟提醒你，终端支持的话还会弹出桌面通知。

**有新版本时告诉你**。新版本发布后，顶部会出现提示。按 `U` 能看到从你的版本到最新版之间的所有改动，可以直接更新，也可以跳过这个版本。

![更新面板：从当前版本到最新版本的版本轨道，以及每个版本的改动](.github/screenshots/update.webp)

## 快捷键

| 按键             | 作用                     |
| ---------------- | ------------------------ |
| `1`–`5`、`Tab`   | 切换标签页               |
| `↑` `↓`、`j` `k` | 移动或滚动               |
| `Enter`          | 打开                     |
| `Esc`            | 返回                     |
| `/`              | 全局搜索                 |
| `Ctrl+O`         | 回到搜索前的位置         |
| `?`              | 查看当前页面的全部快捷键 |
| `U`              | 查看更新和更新说明       |
| `q`              | 退出                     |

## 命令

命令会尽量读取本地缓存，所以大多数命令离线也能用。本地日历超过一小时没更新时，`nbtca events` 才会联网。

```text
nbtca                                      打开全屏界面
nbtca today [--json]                       今天还剩的课和活动
nbtca remind [--before=<分钟>]             上课和活动开始前提醒
nbtca recap                                打开年度回顾
nbtca events [--today|--week|--month] [--search=<关键词>] [--json]
nbtca events --subscribe [--open]          社团日历的订阅地址
nbtca schedule login|terms|export|logout
nbtca exams [--term=2025-2] [--json] [--output=exams.ics]
nbtca grades [--term=2025-2] [--json]
nbtca prompt [--json] [--shell=fish|zsh|bash|tmux]
nbtca status [--watch]                     查看社团在线服务的状态
nbtca docs | website | github | roadmap | repair [--open]
nbtca lang zh|en
nbtca update
```

运行 `nbtca --help` 可以看到所有参数。任何命令加上 `--plain` 都会输出不带颜色的文本。

运行 `nbtca help events` 可以查看单个命令的参数和示例。`nbtca events --plain` 每行输出一个活动，依次是开始时间、名称和地点，中间用制表符分隔，方便交给 `cut` 和 `awk`。

### 命令提示符

`nbtca prompt` 会输出正在上的课或今天的下一节课，例如 `● 高等数学 · 3-201 · 还剩 17 分钟`，没有课时什么都不输出。它只读取本地保存的课表，速度足够在每次显示提示符时运行。把对应 shell 的配置加进去：

```bash
nbtca prompt --shell=fish >> ~/.config/fish/config.fish
nbtca prompt --shell=zsh >> ~/.zshrc
```

`--shell=bash` 和 `--shell=tmux` 用法相同。加上 `--json` 会把这节课输出成对象，没有课时输出 `null`，方便接入其他提示符工具。

### 提醒

`nbtca remind` 会在今天每节有具体时间的课和活动开始前 10 分钟提醒你，用 `--before=5` 可以改成提前 5 分钟。每次提醒都会输出一行文字、响一下提示音，并请求终端弹出桌面通知。iTerm2、WezTerm、Ghostty、Kitty、Windows Terminal、GNOME Terminal 和 foot 都能显示通知。在 tmux 里使用时，先运行 `tmux set -g allow-passthrough on`。

### 考试和成绩

默认查询当前学期。用 `--term` 查其他学期，或者在界面里按 `s` 切换。学校公布之前，考试时间会显示为「尚未公布」。成绩保留学校给出的原始分数或等级，Prompt 不计算 GPA。`--output=exams.ics` 会把已公布时间的考试导出为一份私人日历，并说明跳过了几门。一门有时间的考试都没有时，不会改动文件。

## 设置

在「设置」标签页里可以修改语言、图标、颜色、图片精细度和装饰。下面这些环境变量会覆盖界面里的设置：

| 变量                                   | 作用                                             |
| -------------------------------------- | ------------------------------------------------ |
| `NBTCA_MOTION=full\|basic\|none`       | 动效多少。`basic` 只保留颜色渐变，去掉移动效果。 |
| `NBTCA_NO_MOTION=1`                    | 关闭动效。                                       |
| `NBTCA_ICON_MODE=unicode\|ascii\|auto` | 使用 Unicode 符号或纯 ASCII。                    |
| `NBTCA_COLOR_MODE=on\|off\|auto`       | 强制开启或关闭颜色，也支持 `NO_COLOR`。          |
| `NBTCA_NO_UPDATE_CHECK=1`              | 不向 npm 检查新版本。设置了 `CI` 时也不检查。    |

设置保存在 `$XDG_CONFIG_HOME/nbtca`，缓存保存在 `$XDG_STATE_HOME/nbtca`。

## 隐私

Prompt 从不保存你的密码。它只把账号信息发给学校的 WebVPN 和统一身份认证，保存下来的登录状态只有你自己能读取。考试和成绩记录只放在内存里，不会缓存。为了标出新出的成绩，Prompt 会为每门已见过成绩的课保存一个加盐的指纹，不保存成绩本身，退出登录时会一并删除。客户端每天向 npm 查询一次最新版本号，按 `U` 时会从 GitHub 读取更新说明，这两个请求都不带任何个人信息。详见 [SECURITY.md](SECURITY.md)。

## 参与开发

欢迎提 issue 和 pull request。搭建开发环境和运行检查的方法见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

[MIT](LICENSE) © NBTCA
