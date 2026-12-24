// 「みんなで協力して集める」表示のための集計（純粋関数、DOM・ネットワーク非依存）。
//
// 協力の単位は投稿者（pubkey）と写真（投稿に含まれる画像）で、面の充足は
// state/gauge.ts の computeGauge が正。ここでは場所カード・活動ログ（冒頭の
// 要約行を含む）・場所ページに出す「協力者数／写真総数／最新の寄せ手」を、
// 取得済みの投稿（browse/place-feed の PlacePosts）から導く。
// 表示名（authorLabel）は取得側で解決済みのものを使う。

import type { Place } from "../data/places.ts";
import type { PlacePosts } from "./place-feed.ts";
import type { PhotoPost } from "./parse.ts";

/** 1つの場所の協力の集計。 */
export interface PlaceGathering {
  /** その場所の投稿者の distinct 数。 */
  contributorCount: number;
  /** その場所の写真の総数（投稿に含まれる画像の合計）。 */
  photoCount: number;
  /** 最新の投稿（createdAt が最大、同点はイベント id の辞書順で大きい方）。無ければ null。 */
  latestPost: PhotoPost | null;
}

/** 投稿群から1つの場所の協力を集計する。入力の並び順には依存しない。 */
export function summarizePlaceGathering(posts: readonly PhotoPost[]): PlaceGathering {
  const contributors = new Set<string>();
  let photoCount = 0;
  let latestPost: PhotoPost | null = null;
  for (const post of posts) {
    contributors.add(post.pubkey);
    photoCount += post.imageUrls.length;
    if (
      latestPost === null ||
      post.createdAt > latestPost.createdAt ||
      (post.createdAt === latestPost.createdAt && post.id > latestPost.id)
    ) {
      latestPost = post;
    }
  }
  return { contributorCount: contributors.size, photoCount, latestPost };
}

/** 全場所ぶんの協力の集計（トップの活動ログの要約行用）。 */
export interface GatheringTotals {
  /** 全場所を通じた投稿者の distinct 数（同じ人が複数場所に寄せても1人）。 */
  contributorCount: number;
  /** 全場所の写真の総数。 */
  photoCount: number;
  /** 全場所の投稿の総数。 */
  postCount: number;
}

/** 場所ごとの投稿の Map から全体の協力を集計する。 */
export function summarizeAllGathering(
  byPlace: ReadonlyMap<string, PlacePosts>,
): GatheringTotals {
  const contributors = new Set<string>();
  let photoCount = 0;
  let postCount = 0;
  for (const entry of byPlace.values()) {
    for (const post of entry.posts) {
      contributors.add(post.pubkey);
      photoCount += post.imageUrls.length;
      postCount += 1;
    }
  }
  return { contributorCount: contributors.size, photoCount, postCount };
}

/** 活動ログの要約行に出す顔バッジ（投稿者の頭文字と色）。色は pubkey から決定的に選ぶ。 */
export interface ContributorBadge {
  /** 表示名の頭文字（引けなければ短縮表示の頭文字）。 */
  initial: string;
  /** BADGE_COLORS のインデックス。 */
  colorIndex: number;
}

/** 顔バッジの色（ドラクエ風テーマの地の上で映える色を並べたもの）。 */
export const BADGE_COLORS: readonly string[] = [
  "#e4572e",
  "#2e9e5b",
  "#3a7bd5",
  "#b03a8c",
  "#c9920e",
  "#0e9594",
];

/** pubkey から決定的に色インデックスを引く（単純な文字列ハッシュ）。 */
function colorIndexFor(pubkey: string): number {
  let hash = 0;
  for (let i = 0; i < pubkey.length; i++) {
    hash = (hash * 31 + pubkey.charCodeAt(i)) >>> 0;
  }
  return hash % BADGE_COLORS.length;
}

/**
 * 活動ログの要約行に出す顔バッジを、新しい投稿の著者から順に distinct で集める。
 * 投稿が無い場合は空配列。
 */
export function contributorBadges(
  byPlace: ReadonlyMap<string, PlacePosts>,
  limit = 4,
): ContributorBadge[] {
  const allPosts = [...byPlace.values()].flatMap((entry) => entry.posts);
  const newestFirst = [...allPosts].sort(
    (a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
  );
  const seen = new Set<string>();
  const badges: ContributorBadge[] = [];
  for (const post of newestFirst) {
    if (seen.has(post.pubkey)) continue;
    seen.add(post.pubkey);
    badges.push({
      initial: [...post.authorLabel][0] ?? "?",
      colorIndex: colorIndexFor(post.pubkey),
    });
    if (badges.length >= limit) break;
  }
  return badges;
}

/** 活動ログの1行（投稿イベント単位）。 */
export interface ActivityEntry {
  postId: string;
  authorLabel: string;
  placeId: string;
  placeName: string;
  /** その投稿の写真枚数。 */
  photoCount: number;
  createdAt: number;
}

/**
 * 全場所の投稿から活動ログを作る。新しい順（同点はイベント id の辞書順で
 * 大きい方を先に）で最大 limit 件。場所定義に無い場所IDの投稿は、
 * 場所名が引けないためログには出さない。
 */
export function buildActivityLog(
  byPlace: ReadonlyMap<string, PlacePosts>,
  places: readonly Place[],
  limit = 5,
): ActivityEntry[] {
  const nameById = new Map(places.map((place) => [place.id, place.name]));
  const entries: ActivityEntry[] = [];
  for (const [placeId, entry] of byPlace) {
    const placeName = nameById.get(placeId);
    if (placeName === undefined) continue;
    for (const post of entry.posts) {
      entries.push({
        postId: post.id,
        authorLabel: post.authorLabel,
        placeId,
        placeName,
        photoCount: post.imageUrls.length,
        createdAt: post.createdAt,
      });
    }
  }
  entries.sort(
    (a, b) => b.createdAt - a.createdAt || (a.postId < b.postId ? 1 : a.postId > b.postId ? -1 : 0),
  );
  return entries.slice(0, limit);
}
