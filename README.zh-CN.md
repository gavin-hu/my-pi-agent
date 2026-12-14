# my-pi-agent

[English](./README.md) · **简体中文**

[![CI](https://github.com/gavin-hu/my-pi-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/gavin-hu/my-pi-agent/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40gavin-hu%2Fmy-pi-agent)](https://www.npmjs.com/package/@gavin-hu/my-pi-agent)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![built for Pi](https://img.shields.io/badge/built%20for-Pi-5A4FCF)](https://pi.dev)

`my-pi-agent` 是一个 [Pi](https://pi.dev) 包，在你已经使用的智能体之上新增一组精选
扩展、技能和主题 —— 安装整个包，关掉你不需要的部分，其余照常使用 Pi。

本页是一张地图：每个扩展一行，并指向拥有它的那个页面。[`docs/extensions/`](./docs/extensions/) 下的每一页
都写清它做什么、如何上手，以及它应答的每一个名字。

![一个运行 Pi TUI 的终端窗口，穿着 bytefly：头部标出 Pi v1.10.0 与 bytefly v0.35.0 的版本、三行按键提示、带名板的提问「who draws the transcript blocks — pi, or the pack?」及其一行式回答、包自己的 edit 块（src/greet.ts，调用旁标着 +1 −1，四行 diff 把改动的那行先划掉再加一遍）、两个后台任务已完成的通知、计一个工具的回合分隔线、目标与待办两栏、已输入半句的输入框，以及两行页脚（上行为席位名、工作目录、领先上游两次提交的分支，下行为会话模式、上下文指示、按价目计算的费用与模型名）](assets/screens/chrome.png)

## 目录

- [为什么选择这个包](#为什么选择这个包)
- [安装](#安装)
- [包含内容](#包含内容)
- [包会自行做的事](#包会自行做的事)
- [配置](#配置)
- [文档](#文档)
- [参与贡献](#参与贡献)
- [许可证](#许可证)

## 为什么选择这个包

Pi 提供一个精简而锐利的内核。这个包是在其之上的一层，面向希望智能体*先思考、
再安全行动*的人：

- **先规划，再执行。** 只读模式把一次任务变成一份可审阅的计划文件，智能体随后
  按步骤执行。
- **委派与并行。** 专职子智能体运行在各自的 Pi 进程里，耗时构建交给后台任务，
  同一仓库上的多个会话通过「轮次」协作 —— 一块看板、会话之间的邮件，以及一个签字的席位。
- **绝不搞乱检出区。** 隔离只需一条命令：任务切到自己分支的 `git worktree` 中，
  每次提示的首次改动都会生成快照，因此一次糟糕的回合只需一个 `/rewind` 就能回退。
- **跨会话记忆。** 持久笔记以纯 Markdown 保存，可读、可改。
- **连通网络与文件。** 在会话内搜索、抓取、浏览、打开和读取文档与表格，还可通过桥接
  在微信里直接回答当前会话。

## 安装

需要一个可用的 [Pi](https://pi.dev) 安装。下面五个名称**任选其一**安装，不要全部装上；
每行后面的那句话说明这个名称带来什么。只装某个部分时还需要基础包，因为会话的 `serve`
在基础包里，[安装页](./docs/install.md) 写明了哪些需要它。

```bash
pi install npm:@gavin-hu/my-pi-agent         # 全量包：基础包与它的三个部分 —— 一次安装十九个扩展、六个技能与两个主题。
pi install npm:@gavin-hu/pi-bytefly          # bytefly 的基础包：共享库、界面，以及其他每个包所依赖的扩展。
pi install npm:@gavin-hu/pi-bytefly-code     # bytefly 的代码包：仓库即页面 —— 浏览、diff 与审阅，评论留在那一行上。
pi install npm:@gavin-hu/pi-bytefly-team     # bytefly 的团队包：看板、轮次与邮件 —— 一次一张卡片，附带队者的签字。
pi install npm:@gavin-hu/pi-bytefly-wechat   # bytefly 的微信包：Pi 与你自己的微信之间的桥，一个账号、一个所有者。

# 或者固定某个发布版本，整包或基础包：
pi install git:github.com/gavin-hu/my-pi-agent@v0.35.0
pi install git:github.com/gavin-hu/pi-bytefly@v0.35.0
```

五个名称共享同一个版本，并从同一个标签发布，因此一次安装不会混入两个版本。
[`worktree`](./docs/extensions/git.md) 与 [`rewind`](./docs/extensions/git.md) 需要 `PATH`
上有 `git`；其余部分会优雅降级或禁用。Windows、macOS 和 Linux 均可运行，完整检查套件
在每个平台上都会执行。

没有任何东西被分叉，也没有写入任何已安装的 Pi 文件：Pi 通过该包自身的 `package.json`
里的 `pi` manifest 发现这些资源，因此该包能像其他包一样随 Pi 一起升级。之后在 Pi 里，
`/bytefly` 打开控制中心，[`docs/install.md`](./docs/install.md) 带你走完第一次会话。

## 包含内容

19 个扩展、6 个随包技能，以及 2 个主题，按发布它们的包分组：基础包 `@gavin-hu/pi-bytefly`、
各自只带一个界面的三个部分包，以及覆盖这四个包的全量包 `@gavin-hu/my-pi-agent`。
[包一览](./docs/packages/README.md) 写明每个包带什么、需要什么、代价是什么，
[扩展索引](./docs/extensions/README.md) 则按名称列出本包注册的每一个名字。

### 基础包 —— 规划与委派

| 扩展 | 说明 |
|---|---|
| [`plan`](./docs/extensions/plan.md) | 只读规划：先调研、保存计划，经批准后才写入任何内容。 |
| [`subagent`](./docs/extensions/subagent.md) | 把任务委派给一个专职的 Pi 进程，单独运行或并行运行。 |
| [`todo`](./docs/extensions/todo.md) | 带一行式 widget 的持久任务列表。 |
| [`goal`](./docs/extensions/goal.md) | 保存在视野内、并在每个回合前重述的会话目标。 |
| [`question`](./docs/extensions/question.md) | 带标签选项的结构化提问，得到回答后回合才继续。 |
| [`job`](./docs/extensions/job.md) | 后台的长时 shell 命令，以及盯住它们输出的监视器。 |
| [`pending`](./docs/extensions/pending.md) | 把会话欠模型的东西并成一条通知：按来源计数，并给出展开它的命令。 |
| [`capability`](./docs/extensions/capability.md) | 每个回合摆在模型面前的工具清单、对 shell 程序的拒绝，以及用提问代替脚本。 |
| [`serve`](./docs/extensions/serve.md) | 本会话唯一的 loopback 服务，所有浏览器界面共用。 |
| [`git`](./docs/extensions/git.md) | 不用 shell 的 Git：十个读取与六个写入，按会话模式放行。 |
| [`context`](./docs/extensions/context.md) | 看清上下文窗口的去向，并从报告中压缩。 |

### 基础包 —— 保护你的工作

| 扩展 | 说明 |
|---|---|
| [`memory`](./docs/extensions/memory.md) | 跨会话的持久笔记，以可读可改的 Markdown 保存。 |

### 基础包 —— 连通外部世界

| 扩展 | 说明 |
|---|---|
| [`web-access`](./docs/extensions/web-access.md) | 搜索网络，并把页面抓取为可读文本。 |
| [`file-read`](./docs/extensions/file-read.md) | 从本地 PDF、DOCX、DOC、ODT、RTF 或 XLSX 中提取文本。 |
| [`file-open`](./docs/extensions/file-open.md) | 用操作系统原生应用打开或定位文件/目录。 |

### 基础包 —— 界面与维护

| 扩展 | 说明 |
|---|---|
| [`bytefly`](./docs/extensions/bytefly.md) | 可见的那一层：头部、页脚、转录块，以及控制中心。 |

### 团队包 —— 轮次

| 扩展 | 说明 |
|---|---|
| [`team`](./docs/extensions/team.md) | 轮次：谁在场、看板上有什么，以及它对同伴说了什么。 |

### 代码包 —— 仓库即页面

| 扩展 | 说明 |
|---|---|
| [`codebase`](./docs/extensions/codebase.md) | 把工作目录变成页面：`/browse` 的文件树、`/review` 的 diff，可逐行留言。 |

### 微信包 —— 桥

| 扩展 | 说明 |
|---|---|
| [`wechat`](./docs/extensions/wechat.md) | 把一段微信聊天桥接到实时会话。 |

### 技能

按需加载的随包工作流：每个技能的名称和描述会提供给模型，只有任务匹配时才加载完整说明
（`/skill:<name>` 可强制加载）。其余说明在[技能索引](./docs/skills/README.md)。

| 技能 | 说明 |
|---|---|
| [`init`](./packages/pi-bytefly/skills/init/SKILL.md) | 通过交互式访谈与先审阅的计划，创建或更新 Pi 实际读取的指令文件。 |
| [`preview`](./packages/pi-bytefly/skills/preview/SKILL.md) | 用项目自身的组件与样式渲染真实的界面选项，并返回你选定的那一个。 |
| [`refactor`](./packages/pi-bytefly/skills/refactor/SKILL.md) | 审计重复代码、过大模块、耦合与结构漂移，并把你选定的重构带到完成。 |
| [`next`](./packages/pi-bytefly/skills/next/SKILL.md) | 从本次会话建议接下来做什么；会话为空时则基于代码树。 |
| [`board-triage`](./packages/pi-bytefly-team/skills/board-triage/SKILL.md) | 把看板上未完成的卡片整理成有优先级的波次计划。 |
| [`doctor`](./packages/pi-bytefly/skills/doctor/SKILL.md) | 检查实时会话与本包中损坏或退化的部分。 |

### 主题

[`bytefly-dark`](./packages/pi-bytefly/themes/bytefly-dark.json) 是 GitHub 风格的深色调色板，
[`bytefly-light`](./packages/pi-bytefly/themes/bytefly-light.json) 是其浅色搭档，并支持可选的自动
浅色/深色切换。安装本包不会改变你的主题：通过 `/settings` → **Theme**（或
`/bytefly settings` → **Theme**）选择，
或在 Pi 的 `settings.json` 中把 `"theme"` 设为 `"bytefly-light/bytefly-dark"`
以自动切换。上方的截图
使用 `bytefly-dark`。

截图来自 [`assets/screens/`](./assets/screens/)，各扩展位于
[`docs/extensions/`](./docs/extensions/) 下的页面在需要展示其效果时使用它们。
每个工具块是 [`assets/tools/`](./assets/tools/) 下的一张 PNG：
`bun run capture:tool-pngs` 写出它们，每个块都由其自带的渲染器绘制。

## 包会自行做的事

每次交互式会话启动时，`bytefly` 询问 Pi 的包管理器哪些已配置的包有更新，并用主题化
notice 提示 `pi update --extensions`；Pi 自身的新版本则提示 `pi update`。不会发送
任何会话内容，`PI_OFFLINE` 可跳过检查 ——
[`bytefly` 页面](./docs/extensions/bytefly.md) 说明头部的版本标记与缓存，
[`docs/security.md`](./docs/security.md) 说明信任边界。

## 配置

所有扩展设置都在一个文档 `bytefly.json` 中，从 `<agent-dir>/bytefly.json` 读取，并与检出区
根目录的 `.pi/bytefly.json` 合并（项目优先），位于一个以扩展名命名的顶层 section 下。
多数扩展完全无需配置，需要配置的那些正是 `/bytefly` 里一次会话会改动的十六项设置，
每一项都是这里的一个键。
[`docs/configuration.md`](./docs/configuration.md) 给出解析规则、设置界面操作方式，
以及每个键的类型、默认值和取值范围。

所有扩展默认都开启。若要在加载整包时排除一些扩展，在 `PI_DISABLED_EXTENSIONS`
中按 [`packages/*/extensions/`](./packages/pi-bytefly/extensions/) 下的扩展目录名列出它们：

```bash
PI_DISABLED_EXTENSIONS=todo,job pi -e .
```

该变量只会阻止这些工厂注册，具体规则见
[配置](./docs/configuration.md#environment-variables)；若要移除整包，请使用 Pi 的
`--no-extensions`，或从你的设置中删除该包。

## 文档

| 指南 | 它回答的问题 |
|---|---|
| [文档站点](https://gavin-hu.github.io/my-pi-agent/) | 同样的页面放进浏览器，并用侧边栏串起全部。 |
| [安装](./docs/install.md) | 怎么添加、固定版本、升级，或彻底移除？ |
| [配置](./docs/configuration.md) | 设置放在哪里，这个键是做什么的？ |
| [教程](./docs/tutorials/README.md) | 带我从第一句提示走到一个完成的任务。 |
| [扩展文档](./docs/extensions/) | 这个扩展做什么，我能输入什么？ |
| [安全](./docs/security.md) | 它在我机器上打开了什么，每个界面由什么把关？ |
| [故障排查](./docs/troubleshooting.md) | 终端打印了一句话 —— 接下来怎么办？ |
| [设计系统](./packages/pi-bytefly/lib/surface/tui/README.md) | 屏幕上的颜色、字形与区块各表示什么？ |
| [参与贡献](./CONTRIBUTING.md) | 我要怎么改动这个包本身？ |

## 参与贡献

欢迎贡献。请先阅读 [`CONTRIBUTING.md`](./CONTRIBUTING.md)，了解设置、worktree
分支流程以及改动必须通过的检查。

## 许可证

MIT
