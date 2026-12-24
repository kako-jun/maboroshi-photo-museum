// 場所の定義イベントの形式（タグ名）の正本。
//
// 利用者が追加した場所は、場所の定義を Nostr イベント（kind 1＋アプリタグ）
// として残す（スライス19、Issue #57。規約の正本は docs/architecture.md の
// 「場所の定義イベント」）。場所 ID は定義イベントの id そのもの。
// イベントの構築は nostr/events.ts の buildPlaceDefinitionTemplate、
// 解釈と統合は browse/place-definitions.ts の責務で、形式の定数はここに寄せる
// （place-location.ts と同じ流儀）。
//
// 定義が持つのは名前・時代メモ・ピンだけ。場所ごとに「集める面」を
// 決める仕様は持たない（2026-12-24 に kako の指示で全廃。経緯は
// docs/spec.md）。

/** 場所名のタグ名。定義イベントの目印も兼ねる（写真投稿には付かない）。 */
export const PLACE_NAME_TAG = "place-name";

/** 時代メモのタグ名（任意）。 */
export const PLACE_ERA_TAG = "place-era";
