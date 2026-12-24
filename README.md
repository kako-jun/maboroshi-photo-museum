# maboroshi-photo-museum（まぼろし写真館）

もう行けない・もう存在しない場所の写真を皆で持ち寄り、Nostr で残し、十分に集まったら生成AIで蘇らせる写真共有＋蘇生サービス。懐かしむのではなく、蘇らせることがミッション。

- 本番: https://maboroshi-photo-museum.llll-ll.com
- 仕様: [`docs/spec.md`](./docs/spec.md)
- コード構成: [`docs/architecture.md`](./docs/architecture.md)
- 見た目: [`DESIGN.md`](./DESIGN.md)

旧名 re-re-render から 2026-12-22 に改名（「まぼろし」は伊豆のまぼろし博覧会へのオマージュ。命名は maboroshi-railway と同じく、「まぼろし」をローマ字にし、英語の普通名詞を続ける形）。

## 現在の状態

0段「集める」は実装済みで本番で動いている（1段「幻想モード」以降は未実装）。

- トップ: 実投稿の写真フィードと、実データで計算する場所カード（集まった写真の枚数）
- 場所ページ（`/place/<場所ID>/`）: 場所ごとの投稿と集まり具合（写真の枚数・協力者数）
- 地図（`/map/`）: OpenStreetMap＋Leaflet。実在が確認できた金沢・ダイエー跡にだけ座標とピンがあり、初期中心もそこに寄せてある（他の3件は架空の場所で座標なし）
- 投稿（`/post/`）: 鍵の用意（ローカル鍵／NIP-07／nsec 取り込み）、退色復活と顔マスク（いずれも既定 ON）の前処理つき
- 探す（`/search/`）: 場所名の絞り込みと投稿本文の検索（NIP-50）
- マイページ（`/me/`）: 鍵の状態・操作、自分の投稿、表示名（kind 0）の設定
- 投稿イベントの保全は nostr-keep-relay（タグ `maboroshi-photo-museum` を受理・同期対象に追加済み）

## 開発

前提: Node.js >= 20.3（CI は Node 22）。

```sh
npm ci
npm run dev        # 開発サーバ（http://127.0.0.1:4321）
npm test           # テスト（Vitest）
npm run typecheck  # 型チェック（astro check）
npm run build      # 本番ビルド（dist/ へ出力）
```

デプロイは Cloudflare Pages の Git 連携で、`main` へのマージで自動的に行われる（build command = `npm run build`、output directory = `dist`）。
