# 📦 はこのてんかいず

小学生向け直方体・立方体の展開図3D学習アプリ。

## 機能

- **3D表示**: 立方体・直方体を3Dで表示、ドラッグ/タッチで回転
- **展開図アニメーション**: ボタン1つで立体⇄展開図をアニメーション
- **手動操作**: スライダーで自分のペースで展開/折りたたみ
- **サイズ変更**: よこ・たて・おくのスライダーで自由にサイズ調整
- **プリセット**: 立方体・各種直方体をワンタップで選択
- **辺ラベル**: 各面の名前と辺の長さを表示
- **タブレット対応**: タッチ操作に最適化

## ローカル起動

```bash
npm install
npm run dev
```

ブラウザで http://localhost:3000 を開く。

## Vercelデプロイ

GitHub リポジトリを Vercel に連携して自動デプロイ、または:

```bash
npx vercel --prod
```

## 技術スタック

- Next.js 16 (App Router)
- React Three Fiber + Three.js (3D)
- @react-three/drei (OrbitControls, Text)
- Tailwind CSS v4
- TypeScript
