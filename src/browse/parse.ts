// フィード投稿のパース・整形の純粋関数（DOM・ネットワークに依存しない）。
// Nostr イベント → 表示用の PhotoPost への変換をここに閉じる。
// relay 呼び出しはしない（取得は nostr/client.ts の責務）。

import { isValidPhotoDate } from "../nostr/photo-date.ts";
import type { NostrEvent } from "../nostr/types.ts";
import type { PhotoMeta } from "../state/gauge.ts";

/**
 * フィード表示用の写真投稿。
 *
 * - id / pubkey / createdAt: イベント由来。
 * - authorLabel: 投稿者 pubkey の短縮表示。
 * - dateLabel: 投稿日時の表示文字列（日本時間）。
 * - caption: content から画像 URL を除いた本文（無ければ空文字）。
 * - imageUrls: 写真の URL（出現順・重複なし）。必ず 1 件以上ある。
 * - takenDates: 写真ごとの撮影日（"YYYY-MM-DD"、imageUrls と同じ並び）。
 *   日付の無い写真は null。imeta の taken から取る（本文 URL フォールバック時は全て null）。
 * - takenLabel: メタ行表示用の撮影日まとめ（「撮影 1995年5月1日」）。
 *   日付のある写真が無ければ null。
 */
export interface PhotoPost {
  id: string;
  pubkey: string;
  authorLabel: string;
  createdAt: number;
  dateLabel: string;
  caption: string;
  imageUrls: string[];
  takenDates: (string | null)[];
  takenLabel: string | null;
}

// content 中のインライン画像 URL（クエリ文字列付きも許容）。
// 拡張子: jpg/jpeg/png/gif/webp/avif。大小無視・グローバル（hanoba の parse と同じ正規表現）。
const IMAGE_URL_RE = /(https?:\/\/\S+\.(?:jpe?g|png|gif|webp|avif))(?:\?\S*)?/gi;

/** imeta（NIP-92）1件ぶんの写真情報。 */
export interface ImetaImage {
  url: string;
  /** 撮影日（"YYYY-MM-DD"）。taken が無い・不正な値の場合は null。 */
  takenDate: string | null;
}

/**
 * imeta タグ（NIP-92）から写真情報を出現順に取り出す。
 * 各 imeta タグは ["imeta", "url <URL>", "m <mime>", "taken <撮影日>", …] の形で、
 * url と taken だけを拾う（taken は検証を通った日付だけを採用する）。
 */
export function extractImetaImages(event: NostrEvent): ImetaImage[] {
  const images: ImetaImage[] = [];
  for (const tag of event.tags) {
    if (tag[0] !== "imeta") continue;
    let url: string | null = null;
    let takenDate: string | null = null;
    for (const part of tag.slice(1)) {
      if (part.startsWith("url ")) {
        const value = part.slice(4).trim();
        if (value !== "") url = value;
      } else if (part.startsWith("taken ")) {
        const value = part.slice(6).trim();
        if (isValidPhotoDate(value)) takenDate = value;
      }
    }
    if (url !== null) images.push({ url, takenDate });
  }
  return images;
}

/**
 * imeta タグ（NIP-92）から画像 URL を出現順に取り出す。
 * 各 imeta タグは ["imeta", "url <URL>", "m <mime>", …] の形で、"url " の値だけを拾う。
 */
export function extractImetaImageUrls(event: NostrEvent): string[] {
  return extractImetaImages(event).map((image) => image.url);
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
 * 指定名のタグ（["<name>", "<value>", …]）の値を取り出す。
 * 同名タグが複数ある場合は最初のものだけを見て、その値が空なら
 * 後続の同名タグは探さず null を返す（最初のものを正とする）。
 */
export function firstTagValue(event: NostrEvent, name: string): string | null {
  for (const tag of event.tags) {
    if (tag[0] !== name) continue;
    const value = tag[1];
    if (typeof value === "string" && value !== "") return value;
    return null;
  }
  return null;
}

/**
 * Nostr イベントをゲージ判定用の PhotoMeta に変換する純粋関数。
 *
 * ひも付け規約（docs/architecture.md「投稿タグ規約（place / face）」）:
 * - ["place", "<場所ID>"] が無い投稿は場所に属さないので null を返す。
 * - ["face", "<面ID>"] が無い投稿は facetId を空文字にする。空文字はどの場所の
 *   定義にも無い面IDなので、写真としては数えるがゲージには数えない
 *   （computeGauge が定義外の面を数えない性質を使う）。
 * - 定義外の面IDが付いた投稿もそのまま返す（ゲージに数えないのは computeGauge の責務）。
 */
export function parsePhotoMeta(event: NostrEvent): PhotoMeta | null {
  const placeId = firstTagValue(event, "place");
  if (placeId === null) return null;
  const facetId = firstTagValue(event, "face") ?? "";
  return { id: event.id, placeId, facetId };
}

/** 撮影日（"YYYY-MM-DD"）を「1995年5月1日」形式に整える。 */
export function formatTakenDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match === null) return date;
  return `${Number(match[1])}年${Number(match[2])}月${Number(match[3])}日`;
}

/**
 * 写真ごとの撮影日から、メタ行表示用のまとめを作る。
 * 日付のある写真が無ければ null。同じ日付は1回だけ、出現順に並べる。
 */
function buildTakenLabel(takenDates: readonly (string | null)[]): string | null {
  const distinct: string[] = [];
  for (const date of takenDates) {
    if (date !== null && !distinct.includes(date)) distinct.push(date);
  }
  if (distinct.length === 0) return null;
  return `撮影 ${distinct.map(formatTakenDate).join("、")}`;
}

/**
 * Nostr イベント（kind:1）を表示用 PhotoPost に変換する純粋関数。
 *
 * - 写真の無い投稿はフィードに出さないので null を返す。
 * - caption: content から画像 URL を除去し、行ごとに整えて空行を落とす。
 * - 撮影日は imeta の taken から取る。本文 URL フォールバック時は日付なし。
 */
export function parsePhotoPost(event: NostrEvent): PhotoPost | null {
  const imetaImages = extractImetaImages(event);
  let imageUrls: string[];
  let takenDates: (string | null)[];
  if (imetaImages.length > 0) {
    // URL の重複は最初のものを正とし、その撮影日を採用する。
    const seen = new Set<string>();
    imageUrls = [];
    takenDates = [];
    for (const image of imetaImages) {
      if (seen.has(image.url)) continue;
      seen.add(image.url);
      imageUrls.push(image.url);
      takenDates.push(image.takenDate);
    }
  } else {
    imageUrls = extractContentImageUrls(event.content);
    takenDates = imageUrls.map(() => null);
  }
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
    takenDates,
    takenLabel: buildTakenLabel(takenDates),
  };
}
