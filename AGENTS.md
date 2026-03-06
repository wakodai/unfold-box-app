# リポジトリガイドライン

**日本語で応答してください。**

## プロジェクト構成とモジュール構成
このリポジトリは Next.js（App Router）+ TypeScript のプロジェクトです。
- `app/`: ルートのエントリーポイントとグローバル UI（`layout.tsx`、`page.tsx`、`globals.css`）を配置します。
- `components/`: 再利用可能な React コンポーネントを配置します（例: 3D 描画用の `BoxScene.tsx`）。
- `public/`: SVG やアイコンなどの静的アセットを配置します。
- ルート設定ファイル: `next.config.ts`、`tsconfig.json`、`eslint.config.mjs`、`postcss.config.mjs`。

`tsconfig.json` で設定されている `@/*` のインポートエイリアスを使用してください（例: `@/components/BoxScene`）。

## ビルド・テスト・開発コマンド
依存関係のインストール:
```bash
npm install
```

主要なコマンド:
- `npm run dev`: `http://localhost:3000` でローカル開発サーバーを起動します。
- `npm run build`: 本番ビルドを作成します。
- `npm run start`: ビルド済み成果物から本番サーバーを起動します。
- `npm run lint`: ESLint を実行します（Next.js の core-web-vitals + TypeScript ルール）。

## コーディングスタイルと命名規則
- 言語: TypeScript + React の関数コンポーネント。
- インデント: 2 スペース。セミコロンとダブルクォートは既存ファイルの書き方に合わせて統一してください。
- コンポーネント名・型名: `PascalCase`（例: `BoxScene`、`BoxDimensions`）。
- 変数名・関数名: `camelCase`（例: `targetProgress`、`handleSliderChange`）。
- 定数名: `UPPER_SNAKE_CASE`（例: `MIN_SIZE`、`FACE_COLORS`）。
- ドメインロジックはコンポーネントの近くに置き、重複が出る場合のみ再利用可能な形に切り出してください。

PR を作成する前に `npm run lint` を実行してください。

## テスト方針
現時点ではテストランナーは設定されていません（`package.json` に `test` スクリプトはありません）。
テストが追加されるまでは、以下の方法で変更を確認してください。
- `npm run lint`
- `npm run build`
- `npm run dev` による手動確認

テストを追加する場合は、`*.test.ts` / `*.test.tsx` として関連コードの近くに配置し、`package.json` に `npm test` スクリプトを追加してください。

## コミットとプルリクエストのガイドライン
Git 履歴はまだ整っていません（現在の `main` にはコミットがありません）。今後は次のルールを使用してください。
- コミットメッセージは命令形で簡潔に書いてください。Conventional Commits 形式を推奨します（例: `feat: add unfold progress slider`）。
- PR には、目的、主な変更点、手動確認手順、UI 変更がある場合はスクリーンショットまたは GIF を含めてください。
- 関連する Issue がある場合はリンクし、PR のスコープは小さく保ってください。

## セキュリティと設定の注意点
- シークレット情報はコミットせず、実行時設定には環境変数を使用してください。
- `node_modules/` と `.next/` は生成物として扱ってください。
