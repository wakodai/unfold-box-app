# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## コマンド

```bash
npm run dev      # 開発サーバー起動 (localhost:3000)
npm run build    # プロダクションビルド
npm run lint     # ESLint実行
npm run start    # プロダクションサーバー起動
```

テストは設定されていない。

## アーキテクチャ

小学生向け直方体・立方体の展開図3D学習アプリ（Next.js App Router）。

### ファイル構成

- `app/page.tsx` — UIコントローラー。サイズスライダー、展開/折りたたみボタン、プリセット選択、アニメーション状態管理を担当。Three.jsはSSR非対応のため `BoxScene` を `dynamic import` + `ssr: false` でロード。
- `components/BoxScene.tsx` — Three.jsシーン全体。`BoxScene`（Canvas）→ `Scene`（内部コンポーネント）構造。

### 3Dアニメーション設計

**重要な設計原則**: アニメーション中はReactの`setState`を使わず、`useFrame`内で直接Three.jsオブジェクトの`position`・`rotation`を更新することでパフォーマンスを最適化している。

- `progressRef`（0=立体, 1=展開図）を`useRef`で管理
- `targetProgress`（props）が変化するとEaseInOutアニメーション開始（1000ms）
- `manualProgress`（props）が非nullのとき手動操作モード（アニメーション停止）
- 各面（6面）は`BoxFace`コンポーネント。`groupRefs`配列でrefを管理し、`useFrame`でslerp補間
- 面の折りたたみ状態→展開図状態の座標変換は`buildFaceConfigs()`で定義

### `next.config.ts`

`reactStrictMode: false` — React StrictModeがWebGLコンポーネントを開発時に二重マウントしてContext Lostを引き起こすため無効化。

### スタイリング

Tailwind CSS v4。グローバルスタイルは `app/globals.css`。
