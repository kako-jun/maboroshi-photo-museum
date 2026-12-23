// 投稿者の表示名（kind:0 プロフィール）の解決。取得（nostr/client）と
// パース・適用（純粋関数）の合成をここに寄せ、各フィードの合成関数から使う。
//
// 名前が引けない・取得できない場合は従来の短縮表示（parse.ts の authorLabel）の
// ままにする。名前の取得失敗で投稿の表示自体を壊さない（hanoba の流儀）。

import { fetchProfileEvents } from "../nostr/client.ts";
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
