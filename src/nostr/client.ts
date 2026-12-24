// Nostr クライアント。リレーへの接続・取得・publish はこの 1 モジュールに集約する。
// 他モジュールや React 島から relay 呼び出しをばら撒かない（hanoba の流儀）。

import type { Filter } from "nostr-tools";
import { SimplePool } from "nostr-tools/pool";
import { normalizeURL } from "nostr-tools/utils";
import { RELAYS, SEARCH_RELAYS, TAG_MABOROSHI } from "./constants.ts";
import type { NostrEvent } from "./types.ts";

// リレー取得の最大待ち時間（ms）。EOSE を返さない・接続が滞るリレーがあっても
// querySync をここで打ち切り、UI が「読み込み中」で固まらないようにする（hanoba と同じ作法）。
// 期限内に届いたイベントだけで解決する（部分結果でも空でも UI は前へ進む）。
const QUERY_MAXWAIT = 4000;

// 保存の土台取得専用の最大待ち時間（ms）。querySync は全リレーの EOSE で解決し、
// maxWait は「EOSE を返さないリレーを見なし EOSE にするまでの上限」として働く。
// 読み取り用の QUERY_MAXWAIT（4秒）では、応答の遅いリレーにある最新の kind:0 を
// 取りこぼしたまま土台が決まってしまうおそれがあるため、既存 kind:0 を上書きする
// 保存の土台では上限を長く取り、全リレーの応答が揃うまで待つ。
const PROFILE_SAVE_MAXWAIT = 15000;

// SimplePool はシングルトンとして遅延生成する（最初の取得時に WebSocket 接続）。
let pool: SimplePool | null = null;

function getPool(): SimplePool {
  if (pool === null) {
    pool = new SimplePool();
  }
  return pool;
}

/**
 * フィルタを指定してリレー群へ問い合わせる共通処理。
 *
 * - 複数リレーから同じイベントが重複して届くので id で一意化し、新しい順に並べて返す。
 * - 問い合わせ先のリレーにひとつも接続できなかった場合は throw する
 *   （呼び出し側が「取得失敗」を表示できる）。接続できたうえで 0 件なのは
 *   正常（まだ投稿が無い）として空配列を返す。
 * - options.maxWait は EOSE 待ちの上限（ms）で、既定は読み取り用の QUERY_MAXWAIT。
 *   全リレーの応答の揃い具合を厳密にしたい保存の土台取得だけが長くする。
 */
async function queryEvents(
  relays: string[],
  filter: Filter,
  options?: { maxWait?: number },
): Promise<NostrEvent[]> {
  const p = getPool();
  const events = await p.querySync(relays, filter, {
    maxWait: options?.maxWait ?? QUERY_MAXWAIT,
  });
  const connectionStatus = p.listConnectionStatus();
  // listConnectionStatus のキーは nostr-tools が内部で保持する正規化形の URL
  // （末尾スラッシュ付き、例 wss://nos.lol/）。アプリ側の URL（末尾スラッシュなし）の
  // まま照合すると常に undefined になり、接続できているリレーも未接続と誤判定して
  // 常時 throw してしまう（スライス29で修正）。必ず normalizeURL で揃えてから引く。
  const statuses = relays.map((relay) => connectionStatus.get(normalizeURL(relay)));
  if (statuses.length > 0 && statuses.every((connected) => connected !== true)) {
    throw new Error("no relay reachable");
  }
  const byId = new Map<string, NostrEvent>();
  for (const event of events) {
    byId.set(event.id, event);
  }
  return [...byId.values()].sort((a, b) => b.created_at - a.created_at);
}

/**
 * まぼろし写真館タグ付きの kind:1 イベントを全リレーから取得する。
 * フィルタは { kinds: [1], "#t": [TAG_MABOROSHI], limit }。
 */
export async function fetchTaggedEvents(limit = 60): Promise<NostrEvent[]> {
  return queryEvents(RELAYS, { kinds: [1], "#t": [TAG_MABOROSHI], limit });
}

/**
 * 自分（指定 pubkey）の、まぼろし写真館タグ付き kind:1 イベントを取得する。
 * フィルタは { kinds: [1], "#t": [TAG_MABOROSHI], authors: [pubkey], limit } で、
 * マイページの「自分の投稿」用。並び・失敗の扱いは fetchTaggedEvents と同じ。
 */
export async function fetchOwnEvents(pubkey: string, limit = 60): Promise<NostrEvent[]> {
  return queryEvents(RELAYS, { kinds: [1], "#t": [TAG_MABOROSHI], authors: [pubkey], limit });
}

/**
 * 投稿本文を NIP-50 全文検索する。検索は検索リレー（SEARCH_RELAYS）専用の機能なので、
 * 問い合わせ先は一般リレーではなく検索リレーだけにする。
 * フィルタは { kinds: [1], "#t": [TAG_MABOROSHI], search: <query>, limit } で、
 * タグでまぼろし写真館の投稿に絞ったうえで本文に query を含むものを引く。
 * 並び・失敗の扱いは fetchTaggedEvents と同じ。
 */
export async function searchPosts(query: string, limit = 60): Promise<NostrEvent[]> {
  return queryEvents([...SEARCH_RELAYS], {
    kinds: [1],
    "#t": [TAG_MABOROSHI],
    search: query,
    limit,
  });
}

/**
 * 指定 pubkey 群の kind:0（プロフィール）イベントを取得する。投稿者の表示名の解決用。
 * フィルタは { kinds: [0], authors: pubkeys, limit: pubkeys.length * 2 }。
 * kind:0 は著者ごとに replaceable だが、複数リレーから別世代が届くことがあるので
 * limit に余裕を持たせ、最新1件の採用は呼び出し側（browse/profiles）の責務にする。
 * pubkeys が空なら問い合わせずに空配列を返す。並び・失敗の扱いは fetchTaggedEvents と同じ。
 */
export async function fetchProfileEvents(pubkeys: string[]): Promise<NostrEvent[]> {
  if (pubkeys.length === 0) return [];
  return queryEvents(RELAYS, { kinds: [0], authors: pubkeys, limit: pubkeys.length * 2 });
}

/**
 * 保存の土台専用: 自分（指定 pubkey）の kind:0 を、全リレーの EOSE を待って取得する。
 * 表示名の保存（browse/profiles の loadOwnProfileContent）だけが使う。
 * 読み取り用の fetchProfileEvents と違い、maxWait を PROFILE_SAVE_MAXWAIT まで延ばし、
 * 応答の遅いリレーのイベントも取りこぼさずに、届いた最新の kind:0 を土台にできるようにする。
 * どのリレーにも接続できなければ throw する（呼び出し側は保存を中止する）。
 * フィルタは { kinds: [0], authors: [pubkey], limit: 2 }（fetchProfileEvents で
 * 著者が1人の場合と同じ形）。
 */
export async function fetchProfileEventsForSave(pubkey: string): Promise<NostrEvent[]> {
  return queryEvents(
    RELAYS,
    { kinds: [0], authors: [pubkey], limit: 2 },
    { maxWait: PROFILE_SAVE_MAXWAIT },
  );
}

/**
 * 署名済みイベントを全リレー（RELAYS）へ publish する。
 * 1リレーでも受理（OK）が返れば成功とする（Promise.any・hanoba と同じ作法）。
 * 全リレーが失敗したら throw する（呼び出し側が失敗を表示できる）。
 */
export async function publishEvent(event: NostrEvent): Promise<void> {
  const promises = getPool().publish(RELAYS, event);
  await Promise.any(promises);
}
