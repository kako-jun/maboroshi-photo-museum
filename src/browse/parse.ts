// フィード投稿のパース・整形の純粋関数（DOM・ネットワークに依存しない）。
// Nostr イベント → 表示用の PhotoPost への変換をここに閉じる。
// relay 呼び出しはしない（取得は nostr/client.ts の責務）。

import type { NostrEvent } from "../nostr/types.ts";

/**
 * フィード表示用の写真投稿。
 *
 * - id / pubkey / createdAt: イベント由来。
 * - authorLabel: 投稿者 pubkey の短縮表示。
 * - dateLabel: 投稿日時の表示文字列（日本時間）。
 * - caption: content から画像 URL を除いた本文（無ければ空文字）。
 * - imageUrls: 写真の URL（出現順・重複なし）。必ず 1 件以上ある。
 */
export interface PhotoPost {
  id: string;
  pubkey: string;
  authorLabel: string;
  createdAt: number;
  dateLabel: string;
  caption: string;
  imageUrls: string[];
}

// content 中のインライン画像 URL（クエリ文字列付きも許容）。
// 拡張子: jpg/jpeg/png/gif/webp/avif。大小無視・グローバル（hanoba の parse と同じ正規表現）。
const IMAGE_URL_RE = /(https?:\/\/\S+\.(?:jpe?g|png|gif|webp|avif))(?:\?\S*)?/gi;

/**
 * imeta タグ（NIP-92）から画像 URL を出現順に取り出す。
 * 各 imeta タグは ["imeta", "url <URL>", "m <mime>", …] の形で、"url " の値だけを拾う。
 */
export function extractImetaImageUrls(event: NostrEvent): string[] {
  const urls: string[] = [];
  for (const tag of event.tags) {
    if (tag[0] !== "imeta") continue;
    for (const part of tag.slice(1)) {
      if (part.startsWith("url ")) {
        const url = part.slice(4).trim();
        if (url !== "") urls.push(url);
      }
    }
  }
  return urls;
}

/** content 中の画像 URL を出現順に取り出す。 */
export function extractContentImageUrls(content: string): string[] {
  return [...content.matchAll(IMAGE_URL_RE)].map((match) => match[0]);
}

/**
 * イベントの画像 URL を取り出す。
 * imeta（NIP-92）があればそれを優先し、無ければ本文中の画像 URL を使う。
 * 重複は除き、出現順を保つ。
 */
export function extractImageUrls(event: NostrEvent): string[] {
  const fromImeta = extractImetaImageUrls(event);
  const urls = fromImeta.length > 0 ? fromImeta : extractContentImageUrls(event.content);
  return [...new Set(urls)];
}

/** 投稿者 pubkey の短縮表示（先頭8桁…末尾4桁）。短い入力はそのまま返す。 */
export function shortPubkey(pubkey: string): string {
  if (pubkey.length <= 13) return pubkey;
  return `${pubkey.slice(0, 8)}…${pubkey.slice(-4)}`;
}

const dateTimeFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** 投稿日時（UNIX 秒）を日本時間の「2026年12月24日 10:30」形式に整える。 */
export function formatDateTime(createdAt: number): string {
  const parts: Record<string, string> = {};
  for (const part of dateTimeFormat.formatToParts(new Date(createdAt * 1000))) {
    parts[part.type] = part.value;
  }
  return `${parts.year}年${parts.month}月${parts.day}日 ${parts.hour}:${parts.minute}`;
}

/**
 * Nostr イベント（kind:1）を表示用 PhotoPost に変換する純粋関数。
 *
 * - 写真の無い投稿はフィードに出さないので null を返す。
 * - caption: content から画像 URL を除去し、行ごとに整えて空行を落とす。
 */
export function parsePhotoPost(event: NostrEvent): PhotoPost | null {
  const imageUrls = extractImageUrls(event);
  if (imageUrls.length === 0) return null;
  const caption = event.content
    .replace(IMAGE_URL_RE, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join("\n");
  return {
    id: event.id,
    pubkey: event.pubkey,
    authorLabel: shortPubkey(event.pubkey),
    createdAt: event.created_at,
    dateLabel: formatDateTime(event.created_at),
    caption,
    imageUrls,
  };
}
