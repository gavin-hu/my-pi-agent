# my-pi-agent

[English](./README.md) · **简体中文**

[![CI](https://github.com/gavin-hu/my-pi-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/gavin-hu/my-pi-agent/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/%40gavin-hu%2Fmy-pi-agent)](https://www.npmjs.com/package/@gavin-hu/my-pi-agent)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![built for Pi](https://img.shields.io/badge/built%20for-Pi-5A4FCF)](https://pi.dev)

[**落地页**](https://gavin-hu.github.io/my-pi-agent/) —— 每个界面、四个分包与安装命令，都在同一页。

**bytefly 是 Claude Code 的替代品，以 Pi 包的形式发布。** 基础包
`@gavin-hu/pi-bytefly` 带着核心闭环 —— 先规划再落笔、把任务委派给专职进程、
在 worktree 里护住检出区、跨会话记住事情、连通网络与文件。三个分面包各补一个界面：
`@gavin-hu/pi-bytefly-code` 把仓库当作一个页面来浏览与审阅，评论留在它所在的那一行，
`@gavin-hu/pi-bytefly-team` 让多个会话共用一个仓库，
`@gavin-hu/pi-bytefly-wechat` 把你自己的微信接到实时会话。
`@gavin-hu/my-pi-agent` 一次装上全部四个。什么都不分叉，也没有写入任何已安装的 Pi 文件。

![一个运行 Pi、穿着 bytefly 的终端](assets/screens/hero.png)

## 为什么是 bytefly

- **先规划，再执行。** 只读模式把一次任务变成一份可审阅的计划文件，智能体随后按步骤执行。
- **委派与并行。** 专职子智能体运行在各自的 Pi 进程里，耗时的构建交给后台任务。
- **绝不搞乱检出区。** 任务切到自己分支的 `git worktree` 中，每次提示的首次改动都会生成快照，
  因此一次糟糕的回合只需一个 `/rewind` 就能回退。
- **跨会话记忆。** 持久笔记以纯 Markdown 保存，可读、可改。
- **连通网络与文件。** 在会话内搜索、抓取、浏览、打开和读取文档与表格。
- **仓库即页面。** 文件树、diff，以及留在那一行上的评论。
- **多个会话，一个仓库。** 谁在场、看板上有什么、会话之间的邮件。
- **手机也能加入。** 把一段微信聊天桥接到实时会话。

## 安装

需要一个可用的 [Pi](https://pi.dev) 安装。下面五个名称**任选其一**：

```bash
pi install npm:@gavin-hu/my-pi-agent         # 四个包一次装齐 —— 二十个扩展、七个技能与六个主题。
pi install npm:@gavin-hu/pi-bytefly          # 替代品本体：核心闭环、共享库与界面。
pi install npm:@gavin-hu/pi-bytefly-code     # 把仓库当作页面来浏览与审阅。
pi install npm:@gavin-hu/pi-bytefly-team     # 看板、卡片与会话之间的邮件，并带上 board-triage 技能。
pi install npm:@gavin-hu/pi-bytefly-wechat   # 通往你自己微信的桥 —— 一个账号、一个所有者。

# 或者固定某个发布版本（git 源安装的是四合一的 all-in-one）：
pi install git:github.com/gavin-hu/my-pi-agent@v0.40.0
```

五个名称共享同一个版本，并从同一个标签发布。`worktree` 与 `rewind` 需要 `PATH` 上有
`git`；`code` 工具需要 `PATH` 上有 `codegraph`；轮次（`team`/`card`）、`git` 工具与
`codebase` 审阅需要 git 仓库。Windows、macOS 和 Linux 均可运行，CI 在每个平台上执行检查——包括
Windows 上的真实进程检查。Windows 上文件权限沿用用户目录的 ACL，PowerShell/cmd 命令在语法被
分类前由能力门先询问。全新安装时 bytefly 的配色与启动头就是包级默认值，
不会写入你的设置；`/bytefly` 负责修改外观、计价货币和其它偏好。新工程不需要先敲设置命令：
会话启动时读取推导出的项目就绪状态，缺失的门会在需要时出现 —— 普通目录里的第一次写入会询问
是否在 `main` 上初始化 git，agent 可以通过 `project` 工具确认 git 或项目检查，通过 `init`
起草 `AGENTS.md`。看板、邮件与座位属于团队模式：`/team join` 才激活 `card` 与 `team`，
`/team leave` 回到单人模式。若 `PATH` 上找不到 `git`，就绪状态会报告这一阻塞并提示安装，而不是
给出无法执行的初始化或首次提交操作。同一仓库的第二个会话会收到一次加入轮次的提示；
`/skill:doctor` 打印完整的只读清单。`pi config` 负责扩展与技能的启停。

## 包含内容

二十个扩展、七个随包技能，以及六个主题，按发布它们的包分组：

| 包 | 它做的事 |
|---|---|
| [`@gavin-hu/pi-bytefly`](https://github.com/gavin-hu/my-pi-agent/blob/main/packages/pi-bytefly/README.md) | 核心闭环、共享库、界面、五个技能与六个主题。 |
| [`@gavin-hu/pi-bytefly-code`](https://github.com/gavin-hu/my-pi-agent/blob/main/packages/pi-bytefly-code/README.md) | 仓库即页面：浏览文件树，逐行审阅 diff，并带上 `review` 技能。 |
| [`@gavin-hu/pi-bytefly-team`](https://github.com/gavin-hu/my-pi-agent/blob/main/packages/pi-bytefly-team/README.md) | 轮次、看板与邮件 —— 多个会话共用一个仓库，并带上 `board-triage` 技能。 |
| [`@gavin-hu/pi-bytefly-wechat`](https://github.com/gavin-hu/my-pi-agent/blob/main/packages/pi-bytefly-wechat/README.md) | 微信桥 —— 一个账号、一个所有者，桥接到实时会话。 |
| `@gavin-hu/my-pi-agent` | 四个包一次装齐。 |

`@gavin-hu/pi-bytefly` 的扩展：`serve`、`question`、`todo`、`goal`、`plan`、`subagent`、
`job`、`pending`、`web-access`、`file-read`（PDF、DOCX、XLSX）、`code`（CodeGraph 查询）、`git`、
`file-open`、`memory`、`context`、`capability`、`tool-guide`、`bytefly`。随包技能是 `init`、`preview`、
`delegate`、`next` 与 `doctor`；主题是四季四套 —— `bytefly-spring`、`bytefly-summer`、
`bytefly-autumn`、`bytefly-winter` —— 再加 `bytefly-cool` 与 `bytefly-warm` 这一对。

`@gavin-hu/pi-bytefly-code` 提供 `codebase` 扩展 —— `/code` 上一个页面，分 Browse 与 Review
两个视图 —— 以及 `review` 技能。`@gavin-hu/pi-bytefly-team` 提供 `team` 扩展 —— `team` 与 `card` 两个工具、
`/team` 的看板页面，以及 `board-triage` 技能。`@gavin-hu/pi-bytefly-wechat` 提供 `wechat`
扩展。

## 分包如何协作

基础包可以单独工作：只安装 `@gavin-hu/pi-bytefly`，核心闭环、共享库与界面就已齐备，不需要任何分面包。
三个分面包依赖基础包，并通过基础包的契约 —— 策略效果与规则、设置行、就绪状态行、页脚单元、产物提供者，
以及各自的工具、记录与页面 —— 经由扩展事件总线补充自己的界面。基础包从不导入也不点名任何分面包，
因此缺少某个分面包时它就不会贡献任何内容，基础包的测试也只需在包含基础包的树中即可通过。

## 配置

设置放在 Pi 的 `settings.json` 以及 agent 目录或项目 `.pi/` 目录下的 `bytefly.json` 中，
项目文件盖过全局文件。`/bytefly` 打开设置中心，同时显示 Global 与 Project
两层，按 `s` 选择改动写入哪一层；`pi config` 开关扩展与技能，`PI_DISABLED_EXTENSIONS` 让某个扩展在
本次运行里跳过。capability 在 `.pi/bytefly.json` 中的项目策略只在项目被信任（`/trust` 或
`--approve`）后加载；它的命令信任授权与拒绝保存在用户 `bytefly.json` 的 `capability.grants`
和 `capability.denials` 下，并且只对所属仓库生效。信任只控制这次策略加载：capability 门是效果护栏，不是完整权限系统，
也不是沙箱；在受信任项目里它仍然运行，auto 模式也不会绕过它。上表链接的每个包 README 说明它读取的键。发布历史见 [`CHANGELOG.md`](./CHANGELOG.md)，
公共契约与 1.x 兼容政策见 [`CONTRIBUTING.md`](./CONTRIBUTING.md#compatibility-and-stability)。

## 参与贡献

见 [`CONTRIBUTING.md`](./CONTRIBUTING.md)。

## 许可证

MIT — 见 [`LICENSE`](./LICENSE)。
