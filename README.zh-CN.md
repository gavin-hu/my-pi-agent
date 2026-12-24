# my-pi-agent

[English](./README.md) · **简体中文**

[![CI](https://github.com/gavin-hu/my-pi-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/gavin-hu/my-pi-agent/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40gavin-hu%2Fmy-pi-agent)](https://www.npmjs.com/package/@gavin-hu/my-pi-agent)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![built for Pi](https://img.shields.io/badge/built%20for-Pi-5A4FCF)](https://pi.dev)

**bytefly 是 Claude Code 的替代品，以 Pi 包的形式发布。** 基础包
`@gavin-hu/pi-bytefly` 带着核心闭环 —— 先规划再落笔、把任务委派给专职进程、
在 worktree 里护住检出区、跨会话记住事情、连通网络与文件 —— 三个分面包各自补一个界面：
`@gavin-hu/pi-bytefly-code` 让仓库可浏览、可审阅、可成图，
`@gavin-hu/pi-bytefly-team` 让多个会话共用一个仓库，
`@gavin-hu/pi-bytefly-wechat` 把你自己的微信接到实时会话。
`@gavin-hu/my-pi-agent` 一次装上全部四个。什么都不分叉，也没有写入任何已安装的 Pi 文件：
装上整个包，关掉你不需要的部分，其余照常使用 Pi。

本页是一张地图：每个扩展一行，并指向拥有它的那个页面。[`docs/extensions/`](./docs/extensions/) 下的每一页
都写清它做什么、如何上手，以及它应答的每一个名字。

![一个运行 Pi、穿着 bytefly 的终端：目标与待办两栏、团队看板上被接下的卡片、codebase 提供的评审页面、serve 持有的端口、页脚里的微信桥，以及页脚标出的席位、worktree、花费与模型](assets/screens/hero.png)

## 目录

- [为什么是 bytefly](#为什么是-bytefly)
- [安装](#安装)
- [包含内容](#包含内容)
- [配置](#配置)
- [文档](#文档)
- [参与贡献](#参与贡献)
- [许可证](#许可证)

## 为什么是 bytefly

Claude Code 给你一个检出区、一块屏幕上的一个智能体。基础包保留这套闭环，并补上终端
从未具备的部分；三个分面包把它带到仓库上、带到一组会话之间，也带到你的手机上。

- **先规划，再执行。** 只读模式把一次任务变成一份可审阅的计划文件，智能体随后按步骤执行。
  `pi-bytefly`
- **委派与并行。** 专职子智能体运行在各自的 Pi 进程里，耗时的构建交给后台任务。
  `pi-bytefly`
- **绝不搞乱检出区。** 任务切到自己分支的 `git worktree` 中，每次提示的首次改动都会生成快照，
  因此一次糟糕的回合只需一个 `/rewind` 就能回退。`pi-bytefly`
- **跨会话记忆。** 持久笔记以纯 Markdown 保存，可读、可改。`pi-bytefly`
- **连通网络与文件。** 在会话内搜索、抓取、浏览、打开和读取文档与表格。`pi-bytefly`
- **仓库即页面。** 文件树、diff，以及留在那一行上的评论 —— 在浏览器里呈现，
  也给模型一个可调用的审阅。`pi-bytefly-code`
- **多个会话，一个仓库。** 谁在场、看板上有什么、会话之间的邮件，
  因此交给同伴的是卡片而不是一段话。`pi-bytefly-team`
- **手机也能加入。** 把一段微信聊天桥接到实时会话，一个账号、一个所有者 ——
  智能体就在你随手说话的地方回答。`pi-bytefly-wechat`

## 安装

需要一个可用的 [Pi](https://pi.dev) 安装。下面五个名称**任选其一**安装，不要全部装上；
每行后面的那句话说明这个名称带来什么。每个部分包都依赖基础包以取得共享库，浏览器页面还
需要基础包提供的 `serve` 扩展，[安装页](./docs/install.md) 写明了哪些需要它。

```bash
pi install npm:@gavin-hu/my-pi-agent         # 四个包一次装齐 —— 十九个扩展、六个技能与四个主题。
pi install npm:@gavin-hu/pi-bytefly          # 替代品本体：核心闭环、共享库与界面。
pi install npm:@gavin-hu/pi-bytefly-code     # 把仓库当作页面来浏览、审阅与成图。
pi install npm:@gavin-hu/pi-bytefly-team     # 看板、卡片与会话之间的邮件，并带上 board-triage 技能。
pi install npm:@gavin-hu/pi-bytefly-wechat   # 通往你自己微信的桥 —— 一个账号、一个所有者。

# 或者固定某个发布版本，整包或基础包：
pi install git:github.com/gavin-hu/my-pi-agent@v0.37.0
pi install git:github.com/gavin-hu/pi-bytefly@v0.37.0
```

五个名称共享同一个版本，并从同一个标签发布，因此一次安装不会混入两个版本。
[`worktree`](./docs/extensions/git.md) 与 [`rewind`](./docs/extensions/git.md) 需要 `PATH`
上有 `git`；轮次（`team`/`card`）、`git` 工具与 `codebase` 审阅需要 git 仓库，不在仓库中时会
干净地拒绝或禁用，而 `plan`、`todo`、`goal` 仍可使用。Windows、macOS 和 Linux 均可运行，
完整检查套件在每个平台上都会执行。

没有任何东西被分叉，也没有写入任何已安装的 Pi 文件：Pi 通过该包自身的 `package.json`
里的 `pi` manifest 发现这些资源，因此该包能像其他包一样随 Pi 一起升级。之后在 Pi 里，
`/bytefly` 打开控制中心，[`docs/install.md`](./docs/install.md) 带你走完第一次会话。

## 包含内容

十九个扩展、六个随包技能，以及四个主题，按发布它们的包分组。每个包各有一件事要做：

| 包 | 它做的事 |
|---|---|
| [`@gavin-hu/pi-bytefly`](./docs/packages/pi-bytefly.md) | Claude Code 替代品 —— 核心闭环、共享库、界面，五个技能与四个主题。 |
| [`@gavin-hu/pi-bytefly-code`](./docs/packages/pi-bytefly-code.md) | 代码浏览、审阅与图谱 —— 仓库即页面。 |
| [`@gavin-hu/pi-bytefly-team`](./docs/packages/pi-bytefly-team.md) | 看板、卡片与会话总线 —— 多个会话共用一个仓库，并带上 `board-triage` 技能。 |
| [`@gavin-hu/pi-bytefly-wechat`](./docs/packages/pi-bytefly-wechat.md) | 微信机器人 —— 你自己的微信，一个账号、一个所有者，桥接到实时会话。 |
| [`@gavin-hu/my-pi-agent`](./docs/packages/README.md) | 四个包一次装齐。 |

[包一览](./docs/packages/README.md) 写明每个包带什么、需要什么、代价是什么，
[扩展索引](./docs/extensions/README.md) 则按名称列出本包注册的每一个名字。

### `@gavin-hu/pi-bytefly` —— Claude Code 替代品

| 扩展 | 分组 | 说明 |
|---|---|---|
| [`plan`](./docs/extensions/plan.md) | 规划 | 只读规划：先调研、保存计划，经批准后才写入任何内容。 |
| [`subagent`](./docs/extensions/subagent.md) | 规划 | 把任务委派给一个专职的 Pi 进程，单独运行或并行运行。 |
| [`todo`](./docs/extensions/todo.md) | 规划 | 带一行式 widget 的持久任务列表。 |
| [`goal`](./docs/extensions/goal.md) | 规划 | 保存在视野内、并在每个回合前重述的会话目标。 |
| [`question`](./docs/extensions/question.md) | 规划 | 带标签选项的结构化提问，得到回答后回合才继续。 |
| [`job`](./docs/extensions/job.md) | 规划 | 后台的长时 shell 命令，以及盯住它们输出的监视器。 |
| [`pending`](./docs/extensions/pending.md) | 规划 | 把会话欠模型的东西并成一条通知：按来源计数，并给出展开它的命令。 |
| [`capability`](./docs/extensions/capability.md) | 规划 | 每个回合摆在模型面前的工具清单、对 shell 程序的拒绝，以及用提问代替脚本。 |
| [`serve`](./docs/extensions/serve.md) | 规划 | 本会话唯一的 loopback 服务，所有浏览器界面共用。 |
| [`git`](./docs/extensions/git.md) | 规划 | 不用 shell 的 Git：十个读取与六个写入，按会话模式放行。 |
| [`context`](./docs/extensions/context.md) | 规划 | 看清上下文窗口的去向，并从报告中压缩。 |
| [`memory`](./docs/extensions/memory.md) | 守住 | 跨会话的持久笔记，以可读可改的 Markdown 保存。 |
| [`web-access`](./docs/extensions/web-access.md) | 连通 | 搜索网络，并把页面抓取为可读文本。 |
| [`file-read`](./docs/extensions/file-read.md) | 连通 | 从本地 PDF、DOCX、DOC、ODT、RTF 或 XLSX 中提取文本。 |
| [`file-open`](./docs/extensions/file-open.md) | 连通 | 用操作系统原生应用打开或定位文件/目录。 |
| [`bytefly`](./docs/extensions/bytefly.md) | 界面 | 可见的那一层：头部、页脚、转录块，以及控制中心。 |

**技能** —— 按需加载的随包工作流：每个技能的名称和描述会提供给模型，只有任务匹配时才加载完整说明
（`/skill:<name>` 可强制加载）。其余说明在[技能索引](./docs/skills/README.md)。

| 技能 | 说明 |
|---|---|
| [`init`](./packages/pi-bytefly/skills/init/SKILL.md) | 通过交互式访谈与经批准的计划，编写或更新项目的智能体指令。 |
| [`preview`](./packages/pi-bytefly/skills/preview/SKILL.md) | 用项目自身的组件与样式渲染真实的界面选项，并返回选定的那一个。 |
| [`refactor`](./packages/pi-bytefly/skills/refactor/SKILL.md) | 审计重复代码、规模、耦合与结构漂移，并把你选定的重构带到完成。 |
| [`next`](./packages/pi-bytefly/skills/next/SKILL.md) | 从本次会话建议接下来做什么；会话为空时则基于代码树。 |
| [`doctor`](./packages/pi-bytefly/skills/doctor/SKILL.md) | 检查实时会话与已安装的包中损坏或退化的部分，且不写入。 |

**主题** —— [`bytefly-dark`](./packages/pi-bytefly/themes/bytefly-dark.json) 是 GitHub 风格的深色调色板，
[`bytefly-light`](./packages/pi-bytefly/themes/bytefly-light.json) 是其浅色搭档，
[`bytefly-warm`](./packages/pi-bytefly/themes/bytefly-warm.json) 是模拟 Claude Code 风格的暖色深色调色板，
[`bytefly-cool`](./packages/pi-bytefly/themes/bytefly-cool.json) 是以 Nord 极地冰蓝为灵感的冷色调色板，其浅色画布随系统切换，并支持可选的自动
浅色/深色切换。安装本包不会改变你的主题：通过 `/settings` → **Theme**（或
`/bytefly settings` → **Theme**）选择，
或在 Pi 的 `settings.json` 中把 `"theme"` 设为 `"bytefly-light/bytefly-dark"`
以自动切换。

### `@gavin-hu/pi-bytefly-code` —— 代码浏览、审阅与图谱

| 扩展 | 说明 |
|---|---|
| [`codebase`](./docs/extensions/codebase.md) | 把工作目录变成页面：`/browse` 的文件树、`/review` 的 diff，可逐行留言。 |

### `@gavin-hu/pi-bytefly-team` —— 看板、卡片与会话总线

| 扩展 | 说明 |
|---|---|
| [`team`](./docs/extensions/team.md) | 轮次：谁在场、看板上有什么，以及它对同伴说了什么。 |

**技能** —— 轮次驱动的这一个技能，随它读取的动词一起发布：

| 技能 | 说明 |
|---|---|
| [`board-triage`](./packages/pi-bytefly-team/skills/board-triage/SKILL.md) | 把看板上未完成的卡片整理成有优先级、带证据的波次计划，且不写入。 |

### `@gavin-hu/pi-bytefly-wechat` —— 微信机器人

| 扩展 | 说明 |
|---|---|
| [`wechat`](./docs/extensions/wechat.md) | 把一段微信聊天桥接到实时会话。 |

## 配置

所有扩展设置都在 `bytefly.json` 中，从 `<agent-dir>/bytefly.json` 读取，并与检出区
根目录的 `.pi/bytefly.json` 合并（项目优先），位于一个以扩展名命名的顶层 section 下。
多数扩展完全无需配置，需要配置的那些正是 `/bytefly` 里一次会话会改动的十五项设置：
其中十三行写入 `bytefly.json`，其余两项是 Pi 自己的 **Startup screen** 与 **Theme** 行，
写入 Pi 的 `settings.json` 且仅限全局。
[`docs/configuration.md`](./docs/configuration.md) 给出解析规则、设置界面操作方式，
以及每个键的类型、默认值和取值范围。

**没有提示也会发生的事。** 每次交互式会话启动时，`bytefly` 询问 Pi 的包管理器哪些已配置的包
有更新，并用主题化 notice 提示 `pi update --extensions`；Pi 自身的新版本则提示 `pi update`。
不会发送任何会话内容，`PI_OFFLINE` 可跳过检查 ——
[`bytefly` 页面](./docs/extensions/bytefly.md) 说明头部的版本标记与缓存，
[`docs/security.md`](./docs/security.md) 说明信任边界。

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
| [包一览](./docs/packages/README.md) | 五个名称里我该装哪个，每个带什么？ |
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
