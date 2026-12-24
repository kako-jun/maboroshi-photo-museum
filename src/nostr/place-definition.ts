// 場所の定義イベントの形式（タグ名・面ID・標準の面セット）の正本。
//
// 利用者が追加した場所は、場所の定義を Nostr イベント（kind 1＋アプリタグ）
// として残す（スライス19、Issue #57。規約の正本は docs/architecture.md の
// 「場所の定義イベント」）。場所 ID は定義イベントの id そのもの。
// イベントの構築は nostr/events.ts の buildPlaceDefinitionTemplate、
// 解釈と統合は browse/place-definitions.ts の責務で、形式の定数はここに寄せる
// （place-location.ts と同じ流儀）。

/** 場所名のタグ名。定義イベントの目印も兼ねる（写真投稿には付かない）。 */
export const PLACE_NAME_TAG = "place-name";

/** 時代メモのタグ名（任意）。 */
export const PLACE_ERA_TAG = "place-era";

/** 面（ファセット）のラベルを1つずつ載せるタグ名。並び順が面の並びになる。 */
export const PLACE_FACET_TAG = "place-facet";

/**
 * 面 ID を定義イベント内での順序（0始まり）から決定的に作る。
 * 定義イベントは不変なので、順序から作る ID は安定する。
 */
export function facetIdForIndex(index: number): string {
  return `facet-${index + 1}`;
}

/**
 * 場所追加フォームの初期値として出す、標準の面セット。
 * 組み込みの場所に共通する面（四方・看板・入口・内部）を並べたもの。
 * 追加時に利用者が編集（追加・削除・書き換え）できる前提の叩き台。
 */
export const DEFAULT_FACET_LABELS: readonly string[] = [
  "北面",
  "南面",
  "東面",
  "西面",
  "看板",
  "入口",
  "内部",
];

/**
 * 面ラベルの入力を正規化する: 前後の空白を取り除き、空のものを落とす。
 * 並び順は保つ（面 ID が順序で決まるため）。
 */
export function normalizeFacetLabels(labels: readonly string[]): string[] {
  return labels.map((label) => label.trim()).filter((label) => label !== "");
}
