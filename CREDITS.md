# CREDITS

## 外部素材
**なし。** テクスチャ（畳・襖・壁紙・板張り・屋根・地面など）、家具の形、効果音・環境音はすべてコード内でプロシージャルに生成している。

- テクスチャ：`src/render/pbr.ts`（ver.3 の色・法線・粗さマップ）、`src/render/textures.ts`（Canvas 2D で描画）
- 家具・家・屋外：`src/render/furnitureMeshes.ts`、`src/render/houseBuilder.ts`（Three.js の基本図形の組み合わせ）
- 音：`src/audio/audio.ts`（WebAudio でその場合成）

## ライブラリ
| ライブラリ | ライセンス |
|---|---|
| [three.js](https://threejs.org/)（RoomEnvironment・GTAOPass・EffectComposer などの examples を含む） | MIT |
| [Vite](https://vitejs.dev/) | MIT |
| [TypeScript](https://www.typescriptlang.org/) | Apache-2.0 |
| [Vitest](https://vitest.dev/) | MIT |

## 原案について
家が迷路になる、というアイデアの着想元となった作品のキャラクター・絵・セリフ・ロゴ・名称は使用していない。

## 内装の参考
ユーザーから提供された参考画像（間取り図・和室の模型写真、ver.3 のグラフィックス目標のスクリーンショット）は品質・雰囲気の参考にのみ使い、画像そのものやその中のデザインは取り込んでいない。
