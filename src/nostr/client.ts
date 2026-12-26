// Nostr クライアント。リレーへの接続・取得・publish はこの 1 モジュールに集約する。
// 他モジュールや React 島から relay 呼び出しをばら撒かない（hanoba の流儀）。

import type { Filter } from "nostr-tools";
import { SimplePool } from "nostr-tools/pool";
import { normalizeURL } from "nostr-tools/utils";
import { countCommentsByEvent } from "../browse/comments.ts";
import { countLikes, countLikesByEvent, isLike, latestReaction } from "../browse/reactions.ts";
import { RELAYS, SEARCH_RELAYS, TAG_MABOROSHI } from "./constants.ts";
import { buildDeletionTemplate, buildReactionTemplate, buildReplyTemplate } from "./events.ts";
import { getExistingPublicKeyHex, getPublicKeyHex, isNip07Enabled, signTemplate } from "./keys.ts";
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

// ---- 褒める（kind:7 リアクション）とコメント（kind:1 リプライ）: スライス51 ----
//
// 作法は hanoba の client.ts と同じ:
// - 件数と自分の状態は常に relay 由来の値で揃える（ローカルでの ±1 演算はしない）。
// - 褒めの送信・取り消しは、読み取りリレーで保存を確認できてから成功とする
//   （確認できなければ throw し、呼び出し側は件数・状態を変えない）。
// - 取得の失敗は throw せず、空・0 に倒す（カードは数を出さないだけにする）。

/**
 * 褒め・コメントの読み取り用に自分の公開鍵を引く。
 * getPublicKeyHex は鍵が無いと黙って新規鍵を作ってしまうため、読み取りでは
 * 使わない。保存済み鍵があればそれを使い、NIP-07 有効なら拡張へ聞く
 * （失敗したら undefined＝自分の反応は不明として扱う）。
 */
async function pubkeyForEngagementRead(): Promise<string | undefined> {
  const existing = getExistingPublicKeyHex();
  if (existing !== undefined) return existing;
  if (isNip07Enabled()) {
    try {
      return await getPublicKeyHex();
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * publish したイベントが読み取りリレー（RELAYS）に保存されたかを確認する。
 * `{ ids: [id] }` で引き、1件でも返れば true。取得失敗は false
 * （楽観成功にしない・安全側。hanoba の confirmEventStored と同じ）。
 */
export async function confirmEventStored(id: string): Promise<boolean> {
  try {
    const events = await queryEvents(RELAYS, { ids: [id] });
    return events.some((e) => e.id === id);
  } catch {
    return false;
  }
}

/**
 * 投稿の褒め状態（件数＋自分の反応）を1クエリで取得する（トグル表示の同期用）。
 * 表示側はこの結果をそのまま反映する＝件数と自分の状態を常に relay 由来の値で揃える。
 *
 * - `{kinds:[7], "#e":[eventId]}` で対象投稿宛のリアクションを取得
 * - count は countLikes（1人1つに畳む・否定除外。browse/reactions.ts）
 * - 自分の反応: 自分の pubkey の反応のうち最新（latestReaction）が肯定なら、
 *   その event id を myReactionId とする（否定／取り消し済みなら undefined＝未褒め扱い）
 * - 失敗（オフライン等）は throw せず `{ count: 0, myReactionId: undefined }` に倒す
 * - `opts.excludeReactionId`: 直前に自分が削除確定させた kind:7 の id。
 *   deleteReaction の確認は kind:5 削除イベント自体の保存しか見ておらず、
 *   relay が NIP-09 を適用して対象 kind:7 を検索結果から外すのは非同期な
 *   実装もある。削除直後の再取得でまだ古い kind:7 が返っても、この id を
 *   計算前に除外して「存在しない」ものとして扱う（count・自分の反応判定の両方から外す）。
 */
export async function fetchReactionState(
  eventId: string,
  opts?: { limit?: number; excludeReactionId?: string },
): Promise<{ count: number; myReactionId: string | undefined }> {
  const limit = opts?.limit ?? 500;
  const excludeReactionId = opts?.excludeReactionId;
  try {
    const rawReactions = await queryEvents(RELAYS, { kinds: [7], "#e": [eventId], limit });
    const reactions =
      excludeReactionId === undefined
        ? rawReactions
        : rawReactions.filter((e) => e.id !== excludeReactionId);
    const count = countLikes(reactions);
    const myPubkey = await pubkeyForEngagementRead();
    const myLatest =
      myPubkey === undefined
        ? undefined
        : latestReaction(reactions.filter((e) => e.pubkey === myPubkey));
    const myReactionId = myLatest !== undefined && isLike(myLatest) ? myLatest.id : undefined;
    return { count, myReactionId };
  } catch {
    return { count: 0, myReactionId: undefined };
  }
}

/**
 * 投稿へ褒め（NIP-25 の kind:7）を publish する。
 * 先に自分の既存反応を確認し、同じ人による重複加算を防ぐ。
 * 戻り値は成否のみで件数は返さない（呼び出し側が別途 fetchReactionState で取得する設計）。
 * 保存の確認ができなければ throw する。
 * 鍵が引けない（未用意）場合は throw する（黙って新規鍵を作らない）。
 */
export async function publishReaction(
  targetEventId: string,
  targetPubkey: string,
): Promise<{ status: "published" | "already-reacted" }> {
  const pubkey = await pubkeyForEngagementRead();
  if (pubkey === undefined) {
    throw new Error("鍵が用意できていません");
  }
  const ownReactions = await queryEvents(RELAYS, {
    kinds: [7],
    authors: [pubkey],
    "#e": [targetEventId],
    limit: 100,
  });
  const latestOwnReaction = latestReaction(ownReactions);
  if (latestOwnReaction !== undefined && isLike(latestOwnReaction)) {
    return { status: "already-reacted" };
  }

  const signed = await signTemplate(buildReactionTemplate(targetEventId, targetPubkey));
  await publishEvent(signed);
  if (!(await confirmEventStored(signed.id))) {
    throw new Error("褒めたことを読み取りリレーで確認できませんでした");
  }
  return { status: "published" };
}

/**
 * 自分の kind:7 リアクションを取り消す（NIP-09 kind:5・トグルの「もう一度押す」側）。
 * publishReaction と対称に送信確認を必須にする（この機能は件数表示に直結する
 * ため、確認できないまま成功扱いにすると「取り消したのに件数が減らない／
 * 減ったのに実は残っている」事故になる。確認できなければ throw し、
 * 呼び出し側で件数・状態を変更しないまま失敗を伝えさせる）。
 */
export async function deleteReaction(reactionId: string): Promise<void> {
  const signed = await signTemplate(buildDeletionTemplate([reactionId]));
  await publishEvent(signed);
  if (!(await confirmEventStored(signed.id))) {
    throw new Error("褒めの取り消しを読み取りリレーで確認できませんでした");
  }
}

// バッチ取得（カードのグリッド用）の kind:7/kind:1 上限。
// 固定上限だと投稿数が多いグリッドで1投稿あたりの実効が薄まるため、
// **投稿数に連動**させる＝1投稿あたりの想定上限 PER_EVENT_COUNT_BUDGET を掛け、
// BATCH_COUNT_MAX で天井を切る（リレー負荷の歯止め。hanoba と同じ値）。
// 超人気投稿が多いグリッドでは概数になり得る（既知の制約）。
const PER_EVENT_COUNT_BUDGET = 60;
const BATCH_COUNT_MAX = 5000;

// 統合クエリ（kinds:[7,1]）は2種（褒め/コメント）が1クエリに相乗りするため予算を2倍にする。
// relay は新着降順で limit 件に達すると kind 構成を問わず打ち切るので、これは
// 「片方が他方を押し出す」取りこぼしの緩和であって完全な防止ではない（上の制約の延長）。
function engagementBatchLimit(n: number): number {
  return Math.min(n * PER_EVENT_COUNT_BUDGET * 2, BATCH_COUNT_MAX);
}

/**
 * 複数投稿の褒め数・コメント数を**1クエリで一括取得**する（カードのグリッド用）。
 *
 * 褒め（kind:7）とコメント（kind:1）は同じ `#e:eventIds` 対象で kind だけ違うので、
 * `{kinds:[7,1], "#e":[...eventIds]}` の**1フィルタに統合**して購読本数を減らす。
 * 取得後に kind で2群へ振り分け、`countLikesByEvent` / `countCommentsByEvent` の
 * 純粋集計に渡す（混在のまま渡すと誤カウントするため kind 分離は必須）。
 * 集計ロジックは browse/reactions・browse/comments の責務で、ここは取得と振り分けだけ。
 *
 * - myReactionIds: 自分が褒めている投稿については、その kind:7 の id を返す
 *   （カードのトグル初期表示用。自分が引けない場合は空）。
 * - eventIds が空なら即空 Map 群（query しない）。
 * - 失敗（オフライン等）は throw せず空 Map 群に倒す（カードは count を出さないだけ）。
 */
export async function fetchEngagementCounts(
  eventIds: string[],
): Promise<{
  reactions: Map<string, number>;
  comments: Map<string, number>;
  myReactionIds: Map<string, string>;
}> {
  const empty = {
    reactions: new Map<string, number>(),
    comments: new Map<string, number>(),
    myReactionIds: new Map<string, string>(),
  };
  if (eventIds.length === 0) return empty;
  try {
    const events = await queryEvents(RELAYS, {
      kinds: [7, 1],
      "#e": eventIds,
      limit: engagementBatchLimit(eventIds.length),
    });
    // kind で分離してから各集計へ渡す（混在のまま渡すと誤カウントするため必須）。
    const likeEvents = events.filter((e) => e.kind === 7);
    const commentEvents = events.filter((e) => e.kind === 1);
    const myPubkey = await pubkeyForEngagementRead();
    const myReactionIds = new Map<string, string>();
    if (myPubkey !== undefined) {
      const targets = new Set(eventIds);
      const grouped = new Map<string, NostrEvent[]>();
      for (const event of likeEvents) {
        if (event.pubkey !== myPubkey) continue;
        const targetTag = event.tags.find(
          (tag) => tag[0] === "e" && tag[1] !== undefined && targets.has(tag[1]),
        );
        const id = targetTag?.[1];
        if (id === undefined) continue;
        const list = grouped.get(id) ?? [];
        list.push(event);
        grouped.set(id, list);
      }
      for (const [id, reactions] of grouped) {
        const latest = latestReaction(reactions);
        if (latest !== undefined && isLike(latest)) myReactionIds.set(id, latest.id);
      }
    }
    return {
      reactions: countLikesByEvent(likeEvents, eventIds),
      comments: countCommentsByEvent(commentEvents, eventIds),
      myReactionIds,
    };
  } catch {
    return empty;
  }
}

/**
 * 投稿（kind:1）へのコメント（kind:1 リプライ）を取得する（表示用）。
 * `#e` で親投稿に向けられた kind:1 を集める（NIP-10 のリプライ）。
 *
 * - リレー間の重複は queryEvents 側で id により除去済み。
 * - 失敗（オフライン等）は throw せず空配列に倒す。
 */
export async function fetchReplies(eventId: string, limit = 500): Promise<NostrEvent[]> {
  try {
    return await queryEvents(RELAYS, { kinds: [1], "#e": [eventId], limit });
  } catch {
    return [];
  }
}

/**
 * コメント（kind:1 リプライ）を構築・署名・publish し、署名済みイベントを返す。
 * テンプレートの組み立て（空チェック・タグ）は buildReplyTemplate の責務。
 */
export async function publishReply(input: { content: string; parentId: string }): Promise<NostrEvent> {
  const signed = await signTemplate(buildReplyTemplate(input.content, input.parentId));
  await publishEvent(signed);
  return signed;
}

/**
 * 自分のコメント（kind:1 リプライ）を削除する（NIP-09 kind:5）。
 * publish 失敗（全 relay 落ち）は throw（呼び出し側が UI に伝えられるように）。
 */
export async function deleteComment(commentId: string): Promise<void> {
  const signed = await signTemplate(buildDeletionTemplate([commentId]));
  await publishEvent(signed);
}
