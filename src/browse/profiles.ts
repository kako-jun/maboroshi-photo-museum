// 投稿者の表示名（kind:0 プロフィール）の解決。取得（nostr/client）と
// パース・適用（純粋関数）の合成をここに寄せ、各フィードの合成関数から使う。
//
// 名前が引けない・取得できない場合は従来の短縮表示（parse.ts の authorLabel）の
// ままにする。名前の取得失敗で投稿の表示自体を壊さない（hanoba の流儀）。

import { fetchProfileEvents, fetchProfileEventsForSave, publishEvent } from "../nostr/client.ts";
import { buildProfileTemplate } from "../nostr/events.ts";
import { signTemplate } from "../nostr/keys.ts";
import type { NostrEvent } from "../nostr/types.ts";
import type { PhotoPost } from "./parse.ts";

/**
 * kind:0 の content（JSON）から表示名を取り出す純粋関数。
 * name → display_name の順に拾い、前後の空白は取り除く。
 * 壊れた JSON・オブジェクトでない JSON・名前が無い／文字列でない／空白だけの
 * 場合は null を返す。
 */
export function parseProfileName(content: string): string | null {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return null;
  }
  if (data === null || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  for (const key of ["name", "display_name"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return null;
}

/**
 * kind:0 イベント群から pubkey → 表示名の Map を作る純粋関数。
 * 同じ pubkey には最新の kind:0 を正とし、名前が引けた著者だけを入れる
 * （最新の kind:0 に名前が無ければ、その著者は Map に入らない）。
 * kind:0 でないイベントは無視する。
 */
export function resolveProfileNames(events: readonly NostrEvent[]): Map<string, string> {
  const latest = new Map<string, NostrEvent>();
  for (const event of events) {
    if (event.kind !== 0) continue;
    const current = latest.get(event.pubkey);
    if (current === undefined || event.created_at > current.created_at) {
      latest.set(event.pubkey, event);
    }
  }
  const names = new Map<string, string>();
  for (const [pubkey, event] of latest) {
    const name = parseProfileName(event.content);
    if (name !== null) names.set(pubkey, name);
  }
  return names;
}

/**
 * 投稿群の authorLabel を、名前が引けた著者については表示名に差し替える純粋関数。
 * 名前が引けない著者の投稿はそのまま（短縮表示）返す。
 */
export function applyAuthorNames(
  posts: readonly PhotoPost[],
  names: ReadonlyMap<string, string>,
): PhotoPost[] {
  return posts.map((post) => {
    const name = names.get(post.pubkey);
    return name === undefined ? post : { ...post, authorLabel: name };
  });
}

/**
 * pubkey 群の表示名をリレーから取得して Map にする。
 * 取得失敗時は空 Map を返す（呼び出し側は短縮表示に倒れる）。
 * pubkey が空なら問い合わせない。
 */
export async function loadAuthorNames(
  pubkeys: readonly string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(pubkeys)];
  if (unique.length === 0) return new Map();
  try {
    const events = await fetchProfileEvents(unique);
    return resolveProfileNames(events);
  } catch {
    return new Map();
  }
}

/**
 * 投稿群に表示名を付ける合成。各フィードの合成関数はこれを通すことで、
 * 島ごとに取得を二重に走らせずに名前を解決できる。
 * 投稿が無い場合は取得しない。名前の取得に失敗しても投稿そのものは返す。
 */
export async function withAuthorNames(posts: PhotoPost[]): Promise<PhotoPost[]> {
  if (posts.length === 0) return posts;
  const names = await loadAuthorNames(posts.map((post) => post.pubkey));
  return applyAuthorNames(posts, names);
}

// ---- 自分の表示名の設定（kind:0 の公開） -------------------------------------
//
// 保存の決めごと:
// - 保存前に最新の kind:0 を取得し、その content の name だけを差し替えて
//   公開する（about・picture 等の他の項目は保持する。他のクライアントで
//   設定したプロフィールをこのアプリが消してしまわないため）。
// - 既存 content が壊れた JSON の場合は空のプロフィールとして扱い、
//   name だけの content にする（壊れた項目は復元できないため）。
// - 空の名前は保存不可（UI 側でボタンを無効化する）。名前の削除は扱わない。
// - 土台の取得は、全リレーの応答（EOSE）を待つ専用取得
//   （client の fetchProfileEventsForSave）で行い、届いた最新の kind:0 を
//   土台にする。読み取り用の取得（部分結果でも前へ進む）だと、最新の kind:0 を
//   持つリレーの応答が遅れた場合に古い content で上書きして他の項目を消す
//   おそれがあるため。
// - 全リレーに接続できず土台の取得に失敗したら保存しない（throw する）。
//   空の content で上書きして他の項目を消してしまう事故を防ぐためで、
//   表示名の「読み取り」（loadAuthorNames、失敗時は空 Map）とは倒れ方が違う。

/**
 * 既存の kind:0 content（JSON 文字列、無ければ null）と新しい表示名から、
 * 公開用の新しい content JSON 文字列を作る純粋関数。
 * 既存の他の項目は保持し、name だけを差し替える（名前は前後の空白を除く）。
 * 壊れた JSON・オブジェクトでない JSON は空のプロフィールとして扱う。
 */
export function mergeProfileName(existingContent: string | null, name: string): string {
  let base: Record<string, unknown> = {};
  if (existingContent !== null) {
    try {
      const parsed: unknown = JSON.parse(existingContent);
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        base = { ...(parsed as Record<string, unknown>) };
      }
    } catch {
      base = {};
    }
  }
  base.name = name.trim();
  return JSON.stringify(base);
}

/**
 * kind:0 イベント群から、指定 pubkey の最新の kind:0 の content を取り出す純粋関数。
 * 該当が無ければ null。名前が引けるかどうかは問わない（保存時の土台として
 * content そのものが要るため）。
 * 最新の判定は created_at の大きい方。created_at が同点の場合はイベント id の
 * 辞書順で大きい方を採る（決定的なタイブレーク。同秒に別クライアントから
 * 公開された kind:0 があっても、入力順に左右されず土台が定まるように）。
 */
export function resolveLatestProfileContent(
  events: readonly NostrEvent[],
  pubkey: string,
): string | null {
  let latest: NostrEvent | null = null;
  for (const event of events) {
    if (event.kind !== 0 || event.pubkey !== pubkey) continue;
    if (
      latest === null ||
      event.created_at > latest.created_at ||
      (event.created_at === latest.created_at && event.id > latest.id)
    ) {
      latest = event;
    }
  }
  return latest === null ? null : latest.content;
}

/**
 * 自分の最新の kind:0 の content をリレーから取得する。
 * 取得には全リレーの EOSE を待つ専用取得（fetchProfileEventsForSave）を使い、
 * 応答の遅いリレーの最新の kind:0 も土台に含める。
 * 保存の土台（saveDisplayName）と、自分の表示名の読み取り（loadOwnDisplayName）が使う。
 * kind:0 がまだ無ければ null。取得失敗時は throw する（保存の土台なので、
 * 失敗を握って空として扱うと他の項目を消す事故になる。読み取り側の
 * loadOwnDisplayName はこの throw を握って null に倒す）。
 */
export async function loadOwnProfileContent(pubkey: string): Promise<string | null> {
  const events = await fetchProfileEventsForSave(pubkey);
  return resolveLatestProfileContent(events, pubkey);
}

/**
 * 自分（指定 pubkey）の表示名を取得する。マイページの表示名欄が使う。
 *
 * 取得は保存の土台と同じ EOSE 待ちの専用取得（loadOwnProfileContent）を使う。
 * 読み取り用の取得（loadAuthorNames、maxWait 4000ms・部分結果でも前へ進む）は、
 * 応答の遅いリレーにしか無い kind:0 を取りこぼすことがある。表示名欄は鍵ごとに
 * 一度しか取得しないため、取りこぼすと再読み込みするまで「名前なし」に確定して
 * しまう（スライス39: 既存の nsec を取り込んでも表示名が自動で変わらない不具合）。
 * フィードの著者名は部分結果でもよいので読み取り用のままにし、自分の名前だけを
 * 確実に引く。
 *
 * 名前が無い・引けない場合は null を返す（呼び出し側は未設定の表示にする）。
 * 読み取りなので、保存の土台（loadOwnProfileContent）と違って失敗は握って倒す。
 */
export async function loadOwnDisplayName(pubkey: string): Promise<string | null> {
  try {
    const content = await loadOwnProfileContent(pubkey);
    return content === null ? null : parseProfileName(content);
  } catch {
    return null;
  }
}

/**
 * 自分の表示名を保存する: 最新の kind:0 を取得し、name だけを差し替えた
 * content で kind:0 を署名・公開する。
 * 取得・署名・公開のいずれかが失敗したら throw する（呼び出し側が失敗を表示する）。
 */
export async function saveDisplayName(pubkey: string, name: string): Promise<void> {
  const existing = await loadOwnProfileContent(pubkey);
  const content = mergeProfileName(existing, name);
  const signed = await signTemplate(buildProfileTemplate({ content }));
  await publishEvent(signed);
}
