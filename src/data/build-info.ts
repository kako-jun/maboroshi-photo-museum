// 公開面に出す最小のビルド情報（スライス33）。
// 版表示は他アプリ（hanoba 等）と同じく SemVer ではなく JST のビルド年月日。
// astro.config.mjs の vite.define が __BUILD_DATE__ を埋める。テスト等の
// define が無い文脈では "dev" に落とす（typeof ガードで未定義参照を避ける）。
export const BUILD_DATE: string =
  typeof __BUILD_DATE__ !== "undefined" ? __BUILD_DATE__ : "dev";

// Nostalgic counter（visit）の公開 ID。api.nostalgic.llll-ll.com で発行済み。
// URL: https://maboroshi-photo-museum.llll-ll.com
// （オーナートークンはリポジトリには置かない。この ID は公開情報）。
export const NOSTALGIC_COUNTER_ID = "maboroshi-photo-museum-eafbecdf";
