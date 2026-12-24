import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

// フッタの版表示（vYYYY-MM-DD）用に、JST のビルド年月日を定数として注入する
// （hanoba 等の他アプリと同じ作法。スライス33）。
const BUILD_DATE = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

// 完全静的・バックエンドレス。状態は全て Nostr（クライアント側）に乗る。
// SSR アダプタは持たない（dist/ をそのまま CF Pages に配信）。
export default defineConfig({
  // 本番ドメイン。canonical / og:url 等の絶対 URL 生成に使う。
  site: "https://maboroshi-photo-museum.llll-ll.com",
  output: "static",
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
    define: {
      __BUILD_DATE__: JSON.stringify(BUILD_DATE),
    },
  },
});
