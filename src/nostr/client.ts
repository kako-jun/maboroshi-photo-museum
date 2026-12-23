// Nostr クライアント。リレーへの接続・取得・publish はこの 1 モジュールに集約する。
// 他モジュールや React 島から relay 呼び出しをばら撒かない（hanoba の流儀）。

import type { Filter } from "nostr-tools";
import { SimplePool } from "nostr-tools/pool";
import { RELAYS, TAG_MABOROSHI } from "./constants.ts";
import type { NostrEvent } from "./types.ts";

// リレー取得の最大待ち時間（ms）。EOSE を返さない・接続が滞るリレーがあっても
// querySync をここで打ち切り、UI が「読み込み中」で固まらないようにする（hanoba と同じ作法）。
// 期限内に届いたイベントだけで解決する（部分結果でも空でも UI は前へ進む）。
const QUERY_MAXWAIT = 4000;

// SimplePool はシングルトンとして遅延生成する（最初の取得時に WebSocket 接続）。
let pool: SimplePool | null = null;

function getPool(): SimplePool {
  if (pool === null) {
    pool = new SimplePool();
  }
  return pool;
}

/**
 * フィルタを指定して全リレーへ問い合わせる共通処理。
 *
 * - 複数リレーから同じイベントが重複して届くので id で一意化し、新しい順に並べて返す。
 * - どのリレーにも接続できなかった場合は throw する（呼び出し側が「取得失敗」を表示できる）。
 *   接続できたうえで 0 件なのは正常（まだ投稿が無い）として空配列を返す。
 */
async function queryEvents(filter: Filter): Promise<NostrEvent[]> {
  const p = getPool();
  const events = await p.querySync(RELAYS, filter, { maxWait: QUERY_MAXWAIT });
  const statuses = [...p.listConnectionStatus().values()];
  if (statuses.length > 0 && statuses.every((connected) => !connected)) {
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
  return queryEvents({ kinds: [1], "#t": [TAG_MABOROSHI], limit });
}

/**
 * 自分（指定 pubkey）の、まぼろし写真館タグ付き kind:1 イベントを取得する。
 * フィルタは { kinds: [1], "#t": [TAG_MABOROSHI], authors: [pubkey], limit } で、
 * わたしページの「自分の投稿」用。並び・失敗の扱いは fetchTaggedEvents と同じ。
 */
export async function fetchOwnEvents(pubkey: string, limit = 60): Promise<NostrEvent[]> {
  return queryEvents({ kinds: [1], "#t": [TAG_MABOROSHI], authors: [pubkey], limit });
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
