// フィード投稿のパース・整形の純粋関数（DOM・ネットワークに依存しない）。
// Nostr イベント → 表示用の PhotoPost への変換をここに閉じる。
// relay 呼び出しはしない（取得は nostr/client.ts の責務）。

import { GENERATED_KIND_AI, GENERATED_TAG } from "../nostr/generated.ts";
import { photoYearFromTaken } from "../nostr/photo-date.ts";
import type { NostrEvent } from "../nostr/types.ts";

/**
 * フィード表示用の写真投稿。
 *
 * - id / pubkey / createdAt: イベント由来。
 * - authorLabel: 投稿者 pubkey の短縮表示。
 * - dateLabel: 投稿日の表示文字列（日本時間・日付だけ。時刻は出さない）。
 * - caption: content からメディア URL を除いた本文（無ければ空文字）。
 * - imageUrls: メディアの URL（出現順・重複なし）。必ず 1 件以上ある。
 *   写真投稿では写真の URL、生成物の投稿では画像・動画の URL。
 * - media: メディアごとの表示情報（imageUrls と同じ並び）。動画の判定と
 *   長さ（時間チップ用）を持つ。
 * - generated: 生成物（AI で生成した画像・動画）の投稿かどうか。
 *   印 ["generated", "ai"] で判定する（nostr/generated.ts）。
 * - takenDates: 写真ごとの撮影年（"YYYY"、imageUrls と同じ並び）。
 *   年の無い写真は null。imeta の taken から取り、保存形式が年だけ
 *   （"YYYY"）でも完全な日付（"YYYY-MM-DD"）でも年だけに正規化する
 *   （nostr/photo-date.ts の photoYearFromTaken）。本文 URL
 *   フォールバック時は全て null。生成物には付けない（常に null）。
 * - takenLabel: メタ行表示用の撮影年のまとめ（「撮影 1995年」）。
 *   年のある写真が無ければ null。
 */
export interface PhotoPost {
  id: string;
  pubkey: string;
  authorLabel: string;
  createdAt: number;
  dateLabel: string;
  caption: string;
  imageUrls: string[];
  media: PostMedia[];
  generated: boolean;
  takenDates: (string | null)[];
  takenLabel: string | null;
}

/** メディア1点ぶんの表示情報。 */
export interface PostMedia {
  url: string;
  /** MIME タイプ（imeta の m）。無ければ null。 */
  mime: string | null;
  /** 動画かどうか（MIME が video/ なら動画。無ければ拡張子で判定）。 */
  isVideo: boolean;
  /** 動画の長さ（秒、imeta の duration）。分からなければ null。 */
  durationSec: number | null;
}

// content 中のインライン画像 URL（クエリ文字列付きも許容）。
// 拡張子: jpg/jpeg/png/gif/webp/avif。大小無視・グローバル（hanoba の parse と同じ正規表現）。
const IMAGE_URL_RE = /(https?:\/\/\S+\.(?:jpe?g|png|gif|webp|avif))(?:\?\S*)?/gi;

/** 動画とみなす URL の拡張子（MIME が引けない場合の判定）。 */
const VIDEO_EXT_RE = /\.(?:mp4|webm|mov|m4v)(?:\?\S*)?$/i;

/** MIME と URL から動画かどうかを判定する。 */
export function isVideoMedia(mime: string | null, url: string): boolean {
  if (mime !== null) {
    if (mime.startsWith("video/")) return true;
    if (mime.startsWith("image/")) return false;
  }
  return VIDEO_EXT_RE.test(url);
}

/** imeta（NIP-92）1件ぶんのメディア情報。 */
export interface ImetaImage {
  url: string;
  /** MIME タイプ（m）。無ければ null。 */
  mime: string | null;
  /** 撮影年（"YYYY"）。taken が無い・不正な値の場合は null。 */
  takenYear: string | null;
  /** 動画の長さ（秒、duration）。無い・不正な値の場合は null。 */
  durationSec: number | null;
}

/**
 * imeta タグ（NIP-92）からメディア情報を出現順に取り出す。
 * 各 imeta タグは ["imeta", "url <URL>", "m <mime>", "taken <撮影年>",
 * "duration <秒>", …] の形で、url / m / taken / duration だけを拾う
 * （taken は年だけに正規化できたものだけを採用する）。
 */
export function extractImetaImages(event: NostrEvent): ImetaImage[] {
  const images: ImetaImage[] = [];
  for (const tag of event.tags) {
    if (tag[0] !== "imeta") continue;
    let url: string | null = null;
    let mime: string | null = null;
    let takenYear: string | null = null;
    let durationSec: number | null = null;
    for (const part of tag.slice(1)) {
      if (part.startsWith("url ")) {
        const value = part.slice(4).trim();
        if (value !== "") url = value;
      } else if (part.startsWith("m ")) {
        const value = part.slice(2).trim();
        if (value !== "") mime = value;
      } else if (part.startsWith("taken ")) {
        takenYear = photoYearFromTaken(part.slice(6).trim());
      } else if (part.startsWith("duration ")) {
        const value = Number(part.slice(9).trim());
        if (Number.isFinite(value) && value > 0) durationSec = value;
      }
    }
    if (url !== null) images.push({ url, mime, takenYear, durationSec });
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

const dateFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

/**
 * 投稿日（UNIX 秒）を日本時間の「2026年12月24日」形式に整える。
 * 投稿日はどうでもいい情報なので目立たせない（kako、2026-12-26）:
 * 時刻は出さず、日付だけを控えめに出す。主役は撮影年（takenLabel）。
 */
export function formatDateTime(createdAt: number): string {
  const parts: Record<string, string> = {};
  for (const part of dateFormat.formatToParts(new Date(createdAt * 1000))) {
    parts[part.type] = part.value;
  }
  return `${parts.year}年${parts.month}月${parts.day}日`;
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
 * 生成物（AI で生成した画像・動画）の投稿かどうか。
 * 印 ["generated", "ai"]（nostr/generated.ts）で判定する。
 * 生成物は本物の写真とは分けて扱う: 場所ページでは別の区画に並び、
 * 集まり具合（写真の枚数）や写真フィードには混ぜない。
 */
export function isGeneratedPost(event: NostrEvent): boolean {
  return firstTagValue(event, GENERATED_TAG) === GENERATED_KIND_AI;
}

/**
 * Nostr イベントが属する場所の ID を取り出す純粋関数。
 *
 * ひも付け規約（docs/architecture.md「投稿タグ規約（place）」）:
 * - ["place", "<場所ID>"] が無い投稿は場所に属さないので null を返す。
 * - 写真ごとの属性タグ（写っている面など）は読まない。投稿は
 *   「場所＋写真」だけで、面の仕様は 2026-12-24 に全廃した。
 */
export function parsePhotoPlaceId(event: NostrEvent): string | null {
  return firstTagValue(event, "place");
}

/** 撮影年（"YYYY"）を「1995年」形式に整える。 */
export function formatTakenYear(year: string): string {
  return `${Number(year)}年`;
}

/** 動画の長さ（秒）を時間チップ表示の「0:12」形式に整える。 */
export function formatDurationSec(durationSec: number): string {
  const total = Math.max(0, Math.round(durationSec));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/**
 * 写真ごとの撮影年から、メタ行表示用のまとめを作る。
 * 年のある写真が無ければ null。同じ年は1回だけ、出現順に並べる。
 */
function buildTakenLabel(takenYears: readonly (string | null)[]): string | null {
  const distinct: string[] = [];
  for (const year of takenYears) {
    if (year !== null && !distinct.includes(year)) distinct.push(year);
  }
  if (distinct.length === 0) return null;
  return `撮影 ${distinct.map(formatTakenYear).join("、")}`;
}

/**
 * Nostr イベント（kind:1）を表示用 PhotoPost に変換する純粋関数。
 *
 * - メディアの無い投稿はフィードに出さないので null を返す。
 * - 返信（コメント）は投稿ではない: e タグを持つイベントは、本文に
 *   画像 URL が含まれていても写真投稿として扱わない（スライス51。
 *   コメントはアプリタグも持つため、タグ付き取得に混ざって届く。
 *   写真投稿・場所の定義／編集は e タグを持たないので、この判定で
 *   本物の投稿を落とすことはない）。
 * - caption: content からメディア URL を除去し、行ごとに整えて空行を落とす。
 * - 撮影年は imeta の taken から取る（年だけに正規化）。本文 URL
 *   フォールバック時は年なし。生成物には撮影年を付けない。
 */
export function parsePhotoPost(event: NostrEvent): PhotoPost | null {
  if (event.tags.some((tag) => tag[0] === "e")) return null;
  const generated = isGeneratedPost(event);
  const imetaImages = extractImetaImages(event);
  let imageUrls: string[];
  let media: PostMedia[];
  let takenDates: (string | null)[];
  if (imetaImages.length > 0) {
    // URL の重複は最初のものを正とし、その撮影年を採用する。
    const seen = new Set<string>();
    imageUrls = [];
    media = [];
    takenDates = [];
    for (const image of imetaImages) {
      if (seen.has(image.url)) continue;
      seen.add(image.url);
      imageUrls.push(image.url);
      media.push({
        url: image.url,
        mime: image.mime,
        isVideo: isVideoMedia(image.mime, image.url),
        durationSec: image.durationSec,
      });
      takenDates.push(generated ? null : image.takenYear);
    }
  } else {
    imageUrls = extractContentImageUrls(event.content);
    media = imageUrls.map((url) => ({
      url,
      mime: null,
      isVideo: isVideoMedia(null, url),
      durationSec: null,
    }));
    takenDates = imageUrls.map(() => null);
  }
  if (imageUrls.length === 0) return null;
  let captionSource = event.content.replace(IMAGE_URL_RE, "");
  // 動画 URL など画像の正規表現に掛からないメディア URL も本文から除く
  // （投稿の本文は「一言＋メディア URL の行」で組み立てられるため）。
  for (const url of imageUrls) {
    captionSource = captionSource.split(url).join("");
  }
  const caption = captionSource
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
    media,
    generated,
    takenDates,
    takenLabel: buildTakenLabel(takenDates),
  };
}
