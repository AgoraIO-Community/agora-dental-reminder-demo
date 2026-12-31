# Agora 牙科预约提醒助手演示

## 浏览器预约与可选电话外呼

浏览器日历模式为每次通话生成虚构患者和一条已有预约。核验页面上的虚构出生日期后，可以记录到诊意向、在页面分两步改期，或听完复述后确认取消。另约需联系前台，原时段保持不变。Vercel 通过 Redis 跨实例共享预约。电话外呼需要未配置 Redis 的常驻单实例服务和自备的 Twilio SIP 中继，每批最多五个获准测试的号码。无法操作预约面板的来电者需联系前台改期。详见[实施与配置](docs/DENTAL-IMPLEMENTATION.md)。

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

本文仅翻译文档；应用界面使用英语。语音对话使用英语。

听取虚构的 Boston 牙科预约提醒，表达出席、取消或改期意向；不会更新诊所记录。

**[在线试用 →](https://agora-dental-reminder-demo.vercel.app/?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_live_demo_v1)**

**[Explore more voice AI demos on Agora Recipes →](https://recipes.agora.io/topics/popular-use-cases?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_topics_v1#recipes)**

[![Agora](https://img.shields.io/badge/Voice_AI-Agora-099DFD)](https://www.agora.io/en/products/conversational-ai-engine/)
[![Next.js](https://img.shields.io/badge/Next.js-black?logo=nextdotjs&logoColor=white)](https://nextjs.org/docs)
[![MIT License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

[功能](#features) · [技术栈](#tech-stack) · [本地运行](#run-locally) · [部署到 Vercel](#deploy-to-vercel) · [使用流程](#how-it-works) · [定制](#customize) · [常见问题](#faq) · [更多](#more)

<a id="what-you-can-do"></a>
## 预览

![虚构诊所日历上的待确认改期](.github/images/dental-desktop-review.png)

[通话开始](.github/images/dental-desktop-call-start.png) · [日历与智能体操作](.github/images/dental-desktop-calendar.png) · [移动端确认](.github/images/dental-mobile-review.png) · [移动端摘要](.github/images/dental-mobile-ended.png)

<a id="features"></a>

## 功能

- 听取虚构牙科检查预约的日期、时间、地址和时区。
- 表达会出席、不出席、未决定或想取消、改期。
- 询问到访准备；医疗相关要求需由真实诊所说明。
- 启用演示日历时可在页面授权改期，或听完复述后确认取消。基础语音只提供口头摘要。
- **意见反馈：** 通话结束后告诉我们体验如何、你想做什么。单独打开 demo 时，还可以点击开始按钮下方的 **Don't see your use case?** 提交需求。嵌入式预览会隐藏这个入口。自托管时，在 `lib/submit-feedback.ts` 中配置提交方式即可收集反馈。

<a id="tech-stack"></a>

## 技术栈

- **前端：**  Next.js、React、TypeScript。
- **语音 AI：**  Agora Conversational AI、Agents SDK、RTC、RTM。
- **模型：**  Deepgram STT、OpenAI LLM、MiniMax TTS。

<a id="quick-start"></a>

<a id="run-it"></a>

<a id="try-it"></a>

<a id="conversation"></a>

## 快速开始

<a id="run-locally"></a>

### 使用 npm 创建项目

使用 Node.js 24 创建完整、可编辑的项目：

```bash
npx agora-dental-reminder-demo@latest my-app
cd my-app
```

然后按照下方步骤安装依赖并配置凭据。目标目录必须不存在或为空；生成器不会安装依赖或配置凭据。`@latest` 使用 npm 最新已发布版本，可能与仓库不同。维护者请参阅 [npm 发布与 Vercel 自动化说明（英文）](https://github.com/AgoraIO-Community/agora-dental-reminder-demo/blob/main/docs/npm-release.md)。

### 本地运行

需要 Node.js 24、pnpm 9.15.9，以及已启用 Conversational AI 的 [Agora 项目](https://console.agora.io/)。

**1. 安装与配置**

克隆或下载本仓库，然后在仓库目录中打开终端。

```bash
pnpm install --frozen-lockfile

if [ ! -f .env.local ]; then
  cp env.local.example .env.local
fi
```

在 [Agora Console](https://console.agora.io/) 创建或选择项目。打开 **Manage credentials**，将 **App ID** 和 **Primary certificate** 复制到 `.env.local`（[操作说明](https://docs.agora.io/en/introduction/console-setup)）：

```dotenv
NEXT_PUBLIC_AGORA_APP_ID=your_agora_app_id
NEXT_AGORA_APP_CERTIFICATE=your_agora_app_certificate
```

默认语音和语言模型无需单独配置 API Key。App Certificate 仅限服务端使用，请保存在 `.env.local`，不要暴露在浏览器代码中。配置模板见 [env.local.example](env.local.example)。

**2. 启动应用**

```bash
pnpm run doctor
pnpm run dev
```

打开 [http://localhost:3000](http://localhost:3000)，选择 **Start browser reminder** 并允许使用麦克风。需要时可请助手总结对话，点击挂断按钮（**End session**）结束。

每次会话满 10 分钟自动结束，点击 Start again 可重新开始。

<a id="deployment"></a>

<a id="deploy-to-vercel"></a>

### 部署到 Vercel

[![部署到 Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FAgoraIO-Community%2Fagora-dental-reminder-demo&env=NEXT_PUBLIC_AGORA_APP_ID%2CNEXT_AGORA_APP_CERTIFICATE&envDescription=Agora%20App%20ID%20and%20App%20Certificate%20from%20Agora%20Console.%20Enable%20Conversational%20AI%20for%20the%20project.&envLink=https%3A%2F%2Fdocs.agora.io%2Fen%2Fintroduction%2Fconsole-setup&project-name=agora-dental-reminder-demo&repository-name=agora-dental-reminder-demo)

1. 点击按钮，将本仓库克隆到你的 Git 账户并导入 Vercel。
2. 选择 **Next.js** 和 Node.js 24。
3. 在 **Environment Variables** 中填写 `NEXT_PUBLIC_AGORA_APP_ID` 和 `NEXT_AGORA_APP_CERTIFICATE`，然后部署。
4. 要启用虚构日历，将 `AGENT_TOOL_SERVER_URL` 设为本站公网 HTTPS 源地址，将服务端 `REDIS_URL` 设为支持 TLS、Lua 和 Pub/Sub 的 Redis 连接地址。部署后检查 `/api/dental/bootstrap` 返回的 `toolsEnabled` 是否为 `true`。

Community 官方演示站通过 GitHub Actions 在验证通过后部署生产环境。仅修改 README 或文档不会部署；`main` 上的应用、静态资源、依赖和构建配置变更会触发部署。凭据、路径过滤和手动部署详见[维护者部署说明（英文）](https://github.com/AgoraIO-Community/agora-dental-reminder-demo/blob/main/docs/npm-release.md#production-website-deployment-with-github-actions)。生产部署 workflow 仅在 Community 仓库运行。

<a id="how-it-works"></a>

## 使用流程

1. 选择 **Start browser reminder** 并允许麦克风访问。
2. 试说：“Please remind me of the dental appointment. I would like to discuss changing the time.”
3. 表达会出席、不出席、未决定或想取消、改期。
4. 启用演示日历时，先在预约面板选择 **Move this visit**，再查询替代时段。听完复述后选择 **Confirm new time**。仅口头同意无法改期。保留原约并新增预约需联系前台。普通提醒模式只提供口头摘要。

### 架构

```mermaid
flowchart TB
  Browser["浏览器"] <-->|RTC / RTM| Agent["Agora Agent"]
  Browser <-->|令牌与会话| Server["Next.js"]
  Server --> Basic["基础提醒无工具"]
  Server -->|启用日历| Tools["本次预约的工具"]
  Basic --> Agent
  Tools --> Agent
  Agent -.->|"POST /api/dental/tools/{tool}"| Visit["虚构预约"]
  Browser -->|授权与确认| Visit
  Visit -->|SSE| Browser
  Visit <--> Store["单进程内存或共享 Redis"]
```

**基础提醒**　缺少有效回调地址时，Riley 只讨论示例预约并口头总结，不挂载日历工具。

**模拟日历**　Next.js 在邀请 Agent 前创建预约会话。[当前工具定义](lib/dental/tools.ts)包含十项操作，负责身份核验、查询预约、记录到诊意向、澄清预约需求、查空位、准备改期、准备取消、处理复核、生成前台摘要和记录通话结果。工具通过 `POST /api/dental/tools/{tool}` 回调，预约面板通过 SSE 接收更新。详见 [ARCHITECTURE.md](ARCHITECTURE.md)。

<a id="faq-and-limitations"></a>

<a id="faq"></a>

## 常见问题

### 可以尝试什么？

Please remind me of the dental appointment. I would like to discuss changing the time.

### 能力范围是什么？

基础模式可以讨论到诊意向并听取摘要。日历模式核验虚构出生日期后，可记录到诊意向，或在听完复述后通过语音或页面确认取消。改期须在预约面板选择 **Move this visit**，从本轮空位中选定时间，听完复述后点击 **Confirm new time**。另约请联系前台，原时段不变。

### 哪些内容不会实际执行？

患者和预约均为虚构信息。共享会话加密保存，最长保留两小时，不会更新真实诊所或 Cal.com 的记录。

### 为什么无法启动语音会话？

检查浏览器麦克风权限、输入设备、Agora App ID、App Certificate 和 Conversational AI 权限。请使用 localhost 或 HTTPS。运行 `pnpm run doctor` 检查本地配置，再按页面错误提示重试。

### 可以保存对话副本吗？

可以。在 Inspector 中选择 **Export session evidence**，将当前或最近一次通话下载为 JSON。请在开始新通话或刷新页面前导出。新文件名为 `dental-reminder-session.json`，`scenario` 为 `dental-reminder`。读取历史文件时也应识别 `07-event-confirmation`。分享前请检查转写内容。

<a id="customize"></a>

### 如何让演示更贴近真实业务？

将 `AGENT_TOOL_SERVER_URL` 设为本服务不含路径的公网 HTTPS 源地址。常驻单进程可用内存保存预约。Vercel 等共享部署还需可用的 `REDIS_URL` 和服务端 App Certificate。[邀请接口](app/api/invite-agent/route.ts)根据预约会话决定是否启用工具，单独打开 `enable_tools` 无法创建会话。

通过 [RAG](https://docs.agora.io/en/ai/build/custom-model-integration/custom-llm)、[工具调用](https://docs.agora.io/en/ai/build/tools/custom-tools)或 [MCP](https://docs.agora.io/en/ai/build/tools/mcp-tools) 连接自己的知识库和业务服务。

### 如何适配自己的场景？

按你的场景定制 Agent 提示词、业务工具和界面。

## 许可与来源

采用 [MIT License](LICENSE)。请保留[第三方声明](THIRD_PARTY_NOTICES.md)。

<a id="more"></a>

## 更多

- **[Recipes](https://recipes.agora.io/)：** 探索更多 Agora 演示与集成。
- **[Docs](https://docs.agora.io/en/ai)：** 学习构建和扩展语音 Agent。
- **[Console](https://console.agora.io/)：** 创建项目，管理凭据和用量。
