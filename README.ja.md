# Agora 歯科予約リマインダー デモ

## ブラウザー予約とオプションの電話発信

デモカレンダーでは、通話ごとに架空の患者と既存の予約を生成します。画面の架空の生年月日で本人確認を行い、来院予定を記録できます。日時の変更には画面での二段階の操作が必要です。別の予約は元の日時を維持したまま受付に相談してください。Vercel では Redis で予約を共有します。電話発信には Redis を設定しない単一の常駐サーバーと独自の Twilio SIP トランクが必要です。発信先は許可を得た最大 5 件です。画面を操作できない場合は受付に変更を依頼してください。[実装と設定](docs/DENTAL-IMPLEMENTATION.md)

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

この文書のみ翻訳しています。画面は英語です。会話は英語です。

架空の Boston の歯科予約案内を聞き、来院・キャンセル・変更の希望を伝えます。診療所の記録は更新しません。

**[オンラインデモを試す →](https://agora-dental-reminder-demo.vercel.app/?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_live_demo_v1)**

**[Explore more voice AI demos on Agora Recipes →](https://recipes.agora.io/topics/popular-use-cases?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_topics_v1#recipes)**

[![Agora](https://img.shields.io/badge/Voice_AI-Agora-099DFD)](https://www.agora.io/en/products/conversational-ai-engine/)
[![Next.js](https://img.shields.io/badge/Next.js-black?logo=nextdotjs&logoColor=white)](https://nextjs.org/docs)
[![MIT License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

[機能](#features) · [技術構成](#tech-stack) · [ローカル実行](#run-locally) · [Vercel へのデプロイ](#deploy-to-vercel) · [使い方](#how-it-works) · [カスタマイズ](#customize) · [よくある質問](#faq) · [関連リンク](#more)

<a id="what-you-can-do"></a>
## プレビュー

![架空の診療所カレンダー上の予約変更確認](.github/images/dental-desktop-review.png)

[通話開始](.github/images/dental-desktop-call-start.png) · [カレンダーとエージェント操作](.github/images/dental-desktop-calendar.png) · [モバイルでの確認](.github/images/dental-mobile-review.png) · [モバイルでのまとめ](.github/images/dental-mobile-ended.png)

<a id="features"></a>

## 機能

- 架空の定期歯科検診の日時・住所・タイムゾーンを確認します。
- 来院する・しない・未定・変更や取消の希望を伝えます。
- 一般的な来院案内を確認します。医療上の準備は実際の診療所に確認してください。
- デモカレンダーが有効な場合は画面で日時の変更を承認したり、読み上げ後にキャンセルを確定したりできます。基本モードでは口頭で要約します。
- **フィードバック：** 通話後に使い心地と作りたいものを伝えられます。デモを単独で開くと、開始ボタンの下の **Don't see your use case?** から用途を伝えることもできます。埋め込みプレビューではこのリンクは表示されません。セルフホストの場合は、`lib/submit-feedback.ts` で送信先を設定すると回答を収集できます。

<a id="tech-stack"></a>

## 技術構成

- **フロントエンド：**  Next.js、React、TypeScript。
- **音声 AI：**  Agora Conversational AI、Agents SDK、RTC、RTM。
- **モデル：**  Deepgram STT、OpenAI LLM、MiniMax TTS。

<a id="quick-start"></a>

<a id="run-it"></a>

<a id="try-it"></a>

<a id="conversation"></a>

## はじめに

<a id="run-locally"></a>

### npm でプロジェクトを作成

Node.js 24 で編集可能なプロジェクト全体を作成します。

```bash
npx agora-dental-reminder-demo@latest my-app
cd my-app
```

続いて、以下の手順で依存関係と認証情報を設定してください。作成先は存在しないか、空のディレクトリである必要があります。生成ツールは依存関係のインストールや認証情報の設定を行いません。`@latest` は npm の最新公開版を使用するため、リポジトリと異なる場合があります。メンテナー向けの説明は [npm リリースと Vercel 自動化（英語）](https://github.com/AgoraIO-Community/agora-dental-reminder-demo/blob/main/docs/npm-release.md) を参照してください。

### ローカル実行

Node.js 24、pnpm 9.15.9、Conversational AI を有効にした [Agora プロジェクト](https://console.agora.io/)が必要です。

**1. インストールと設定**

このリポジトリをクローンまたはダウンロードし、そのディレクトリでターミナルを開きます。

```bash
pnpm install --frozen-lockfile

if [ ! -f .env.local ]; then
  cp env.local.example .env.local
fi
```

[Agora Console](https://console.agora.io/) でプロジェクトを作成または選択します。**Manage credentials** を開き、**App ID** と **Primary certificate** を `.env.local` にコピーします（[手順](https://docs.agora.io/en/introduction/console-setup)）。

```dotenv
NEXT_PUBLIC_AGORA_APP_ID=your_agora_app_id
NEXT_AGORA_APP_CERTIFICATE=your_agora_app_certificate
```

デフォルトの音声・言語モデルには別途 API キーは不要です。App Certificate はサーバー専用です。`.env.local` に保存し、ブラウザーのコードに公開しないでください。設定例は [env.local.example](env.local.example) を参照してください。

**2. アプリを起動**

```bash
pnpm run doctor
pnpm run dev
```

[http://localhost:3000](http://localhost:3000) を開き、**Start browser reminder** を選んでマイクの使用を許可します。必要に応じて要約を依頼し、終了ボタン（**End session**）で通話を終えます。

各セッションは10分後に自動終了します。続けるには Start again を選択してください。

<a id="deployment"></a>

<a id="deploy-to-vercel"></a>

### Vercel へのデプロイ

[![Vercel にデプロイ](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FAgoraIO-Community%2Fagora-dental-reminder-demo&env=NEXT_PUBLIC_AGORA_APP_ID%2CNEXT_AGORA_APP_CERTIFICATE&envDescription=Agora%20App%20ID%20and%20App%20Certificate%20from%20Agora%20Console.%20Enable%20Conversational%20AI%20for%20the%20project.&envLink=https%3A%2F%2Fdocs.agora.io%2Fen%2Fintroduction%2Fconsole-setup&project-name=agora-dental-reminder-demo&repository-name=agora-dental-reminder-demo)

1. ボタンからリポジトリを自分の Git アカウントにクローンし、Vercel に取り込みます。
2. **Next.js** と Node.js 24 を選びます。
3. **Environment Variables** で `NEXT_PUBLIC_AGORA_APP_ID` と `NEXT_AGORA_APP_CERTIFICATE` を設定してデプロイします。
4. デモカレンダーを有効にするには、公開 HTTPS オリジンを `AGENT_TOOL_SERVER_URL` に、TLS、Lua、Pub/Sub に対応する Redis の接続先をサーバー専用の `REDIS_URL` に設定します。デプロイ後、`/api/dental/bootstrap` の `toolsEnabled` が `true` であることを確認します。

Community の公式デモは、GitHub Actions で検証に成功した後に本番へデプロイします。README やドキュメントのみの変更ではデプロイせず、`main` のアプリ、静的アセット、依存関係、ビルド設定の変更で実行します。認証情報、パスフィルター、手動デプロイは[メンテナー向けデプロイ設定（英語）](https://github.com/AgoraIO-Community/agora-dental-reminder-demo/blob/main/docs/npm-release.md#production-website-deployment-with-github-actions)を参照してください。本番デプロイの workflow は Community リポジトリでのみ実行します。

<a id="how-it-works"></a>

## 使い方

1. **Start browser reminder** を選び、マイクへのアクセスを許可します。
2. 例: “Please remind me of the dental appointment. I would like to discuss changing the time.”
3. 来院する・しない・未定・変更や取消の希望を伝えます。
4. デモカレンダーが有効な場合は、画面で **Move this visit** を選んでから空き時間を検索します。読み上げ内容を確認し、**Confirm new time** を選択します。音声だけでは変更できません。別の予約を追加するには受付にご相談ください。基本モードでは口頭で要約します。

### アーキテクチャ

```mermaid
flowchart TB
  Browser["ブラウザー"] <-->|RTC / RTM| Agent["Agora Agent"]
  Browser <-->|トークンとセッション| Server["Next.js"]
  Server --> Basic["基本案内はツールなし"]
  Server -->|カレンダー有効| Tools["予約専用ツール"]
  Basic --> Agent
  Tools --> Agent
  Agent -.->|"POST /api/dental/tools/{tool}"| Visit["架空の予約"]
  Browser -->|許可と確定| Visit
  Visit -->|SSE| Browser
  Visit <--> Store["単一プロセスのメモリまたは共有 Redis"]
```

**基本案内**　有効なコールバック先がなければ、Riley はカレンダー用のツールを使わず、予約例について話し、口頭で要約します。

**デモカレンダー**　Next.js は Agent の起動前に予約セッションを作成します。[現在のツール定義](lib/dental/tools.ts)には、本人確認、予約照会、来院予定の記録、予約意図の確認、空き時間検索、変更案の作成、キャンセル案の作成、確認への応答、受付用の要約、通話結果の記録の 10 項目があります。各ツールは `POST /api/dental/tools/{tool}` を呼び出し、画面は SSE で更新を受け取ります。詳しくは [ARCHITECTURE.md](ARCHITECTURE.md) を参照してください。

<a id="faq-and-limitations"></a>

<a id="faq"></a>

## よくある質問

### 何を試せますか？

Please remind me of the dental appointment. I would like to discuss changing the time.

### 対応範囲は何ですか？

基本モードでは来院予定を伝え、口頭の要約を聞けます。カレンダー利用時は架空の生年月日で本人確認を行い、来院予定を記録できます。キャンセルは読み上げ後に音声または画面で確定します。日時の変更には **Move this visit** を選び、提示された候補から選択し、読み上げ後に **Confirm new time** を押してください。別の予約は元の日時を維持したまま受付に相談してください。

### 実行されないことは何ですか？

患者と予約はすべて架空です。共有セッションは暗号化され、最長 2 時間で失効します。実際の診療所や Cal.com の記録は更新しません。

### 音声セッションを開始できないのはなぜですか？

ブラウザーのマイク権限、入力機器、Agora App ID、App Certificate、Conversational AI の利用権限を確認します。localhost または HTTPS を使ってください。`pnpm run doctor` でローカル設定を確認し、画面のエラーに従って再試行します。

### 会話のコピーを保存できますか？

はい。Inspector で **Export session evidence** を選び、現在または直前の通話を JSON でダウンロードできます。次の通話やページ更新の前にエクスポートしてください。ファイル名は `dental-reminder-session.json`、`scenario` は `dental-reminder` です。過去のファイルを読む際は `07-event-confirmation` にも対応してください。共有前に文字起こしを確認してください。

<a id="customize"></a>

### 実際の業務に近づけるにはどうしますか？

`AGENT_TOOL_SERVER_URL` にこのサーバーのパスを含まない公開 HTTPS オリジンを設定します。単一の常駐 Node プロセスではメモリを使えます。Vercel などの共有環境では、利用可能な `REDIS_URL` とサーバー側の App Certificate も必要です。[起動処理](app/api/invite-agent/route.ts)が予約セッションに応じて `enable_tools` を設定します。フラグだけを有効にしてもセッションは作成されません。

[RAG](https://docs.agora.io/en/ai/build/custom-model-integration/custom-llm)、[ツール呼び出し](https://docs.agora.io/en/ai/build/tools/custom-tools)、[MCP](https://docs.agora.io/en/ai/build/tools/mcp-tools) で独自のナレッジベースや業務サービスに接続します。

### 自分の用途に合わせるにはどうしますか？

用途に合わせて Agent のプロンプト、業務ツール、インターフェースを変更します。

## ライセンスと出典

[MIT License](LICENSE) の下で公開しています。[第三者の権利表記](THIRD_PARTY_NOTICES.md)を保持してください。

<a id="more"></a>

## 関連リンク

- **[Recipes](https://recipes.agora.io/)：** Agora のデモや連携例を探せます。
- **[Docs](https://docs.agora.io/en/ai)：** 音声 Agent の構築と拡張を学べます。
- **[Console](https://console.agora.io/)：** プロジェクト、認証情報、使用量を管理します。
