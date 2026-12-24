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

/**
 * 編集対象の場所 ID のタグ名（スライス35、Issue #89）。
 *
 * 場所の編集は、定義イベントを書き換えるのではなく、編集イベント
 * （kind 1＋アプリタグ＋このタグ）として残す。このタグを持つイベントは
 * 定義イベントではなく編集イベントとして解釈する（解釈は
 * browse/place-edits.ts、構築は nostr/events.ts の
 * buildPlaceEditTemplate）。編集は誰でもでき（追加した本人だけに
 * 限らない。みんなで直し合うウィキ的な前提）、最新の編集が勝つ。
 */
export const PLACE_EDIT_TAG = "place-edit";
