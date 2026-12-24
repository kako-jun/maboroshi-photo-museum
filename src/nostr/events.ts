// イベントテンプレート構築の純粋関数。署名・送信はしない（keys / client の責務）。

import { isValidPhotoDate } from "./photo-date.ts";
import {
  PLACE_ERA_TAG,
  PLACE_FACET_TAG,
  PLACE_NAME_TAG,
  normalizeFacetLabels,
} from "./place-definition.ts";
import { formatPlaceLocationValue, isValidPlaceLocation } from "./place-location.ts";
import { buildAutoTags } from "./tags.ts";
import type { EventTemplate } from "./types.ts";

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

/**
 * NIP-98 認証イベント（kind:27235、u / method タグ）を構築する。
 *
 * 備忘: NIP-98 には payload タグ（リクエストボディの sha256）も定義されているが、
 * 現行の nostr.build では任意であり、hanoba の実績形でも省略しているため、ここでも載せない。
 * アップロード先が payload を必須にする場合は、その時点で追加すること。
 */
export function buildNip98AuthEvent(url: string, method: string, createdAt?: number): EventTemplate {
  return {
    kind: 27235,
    created_at: createdAt ?? nowSec(),
    tags: [
      ["u", url],
      ["method", method],
    ],
    content: "",
  };
}

/**
 * プロフィール（kind:0）のテンプレートを構築する。
 *
 * kind:0 は著者ごとに1件が正の replaceable イベントで、タグは付けない
 * （自動付与タグの t / client は写真投稿＝kind:1 のためのもので、プロフィールには載せない）。
 * content はプロフィール項目の JSON 文字列そのまま（組み立ては browse/profiles の
 * mergeProfileName の責務で、既存項目を保持したうえで name だけ差し替える）。
 */
export function buildProfileTemplate(input: {
  content: string;
  createdAt?: number;
}): EventTemplate {
  return {
    kind: 0,
    created_at: input.createdAt ?? nowSec(),
    tags: [],
    content: input.content,
  };
}

/** 投稿する写真1枚ぶんの情報。imeta（NIP-92）の材料になる。 */
export interface PostImage {
  url: string;
  /** MIME タイプ（例: "image/jpeg"）。分かれば imeta の m に載せる。 */
  mime?: string;
  /**
   * 撮影日（"YYYY-MM-DD"、時刻なし）。写真ごとに付く任意項目で、
   * 正本形式で実在する日付のときだけ imeta の taken に載せる
   * （不正な日付は保存しない。検証は photo-date.ts の isValidPhotoDate）。
   */
  date?: string;
}

/**
 * 写真投稿（kind:1）のテンプレートを構築する。
 *
 * タグの並び:
 *   1. 自動付与タグ（buildAutoTags: t / client）
 *   2. ["place", "<場所ID>"]（必須。ひも付け規約の正本は docs/architecture.md）
 *   3. ["face", "<面ID>"]（面を指定した場合だけ）
 *   4. ["place-location", "<緯度>,<経度>"]（場所のピンを採用した場合だけ）
 *   5. 写真ごとの imeta（NIP-92）: ["imeta", "url <URL>", "m <MIME>"?, "taken <撮影日>"?]
 *      taken は撮影日（YYYY-MM-DD、時刻なし）がある写真だけに付く。
 *
 * content は一言（任意・前後の空白は除く）の後に写真 URL を1行ずつ並べる。
 * imeta が読めないクライアントでも本文の URL から写真が見えるようにするためで、
 * 読み取り側（browse/parse.ts）は imeta を優先し、無ければ本文 URL を使う。
 *
 * - placeId が空なら throw（場所に属さない写真投稿は作らない）。
 * - 写真が0枚なら throw（写真投稿が本分。文字だけの投稿は作らない）。
 * - placeLocation は場所のピン（座標は場所に付く。写真には付けない）。
 *   検証を通った座標のときだけタグに載せる（不正な座標は保存しない。
 *   検証は place-location.ts の isValidPlaceLocation）。
 */
export function buildPhotoPostTemplate(input: {
  placeId: string;
  facetId?: string | null;
  caption?: string;
  images: readonly PostImage[];
  placeLocation?: { lat: number; lng: number } | null;
  createdAt?: number;
}): EventTemplate {
  const placeId = input.placeId.trim();
  if (placeId === "") {
    throw new Error("場所が選ばれていません");
  }
  if (input.images.length === 0) {
    throw new Error("写真が選ばれていません");
  }

  const tags: string[][] = [...buildAutoTags(), ["place", placeId]];
  const facetId = input.facetId?.trim();
  if (facetId !== undefined && facetId !== "") {
    tags.push(["face", facetId]);
  }
  if (
    input.placeLocation != null &&
    isValidPlaceLocation(input.placeLocation.lat, input.placeLocation.lng)
  ) {
    tags.push([
      "place-location",
      formatPlaceLocationValue(input.placeLocation.lat, input.placeLocation.lng),
    ]);
  }
  for (const image of input.images) {
    const imeta = ["imeta", `url ${image.url}`];
    if (image.mime !== undefined && image.mime !== "") {
      imeta.push(`m ${image.mime}`);
    }
    if (image.date !== undefined && isValidPhotoDate(image.date)) {
      imeta.push(`taken ${image.date}`);
    }
    tags.push(imeta);
  }

  const caption = (input.caption ?? "").trim();
  const lines = caption === "" ? [] : [caption];
  for (const image of input.images) {
    lines.push(image.url);
  }

  return {
    kind: 1,
    created_at: input.createdAt ?? nowSec(),
    tags,
    content: lines.join("\n"),
  };
}

/**
 * 場所の定義イベント（kind:1）のテンプレートを構築する（スライス19）。
 *
 * 利用者が追加した場所の定義を Nostr に残すためのイベントで、場所 ID は
 * 署名後のイベント id そのものになる（構築時点ではまだ決まらない）。
 * タグの並び:
 *   1. 自動付与タグ（buildAutoTags: t / client）
 *   2. ["place-name", "<場所名>"]（必須。定義イベントの目印を兼ねる）
 *   3. ["place-era", "<時代メモ>"]（時代メモがある場合だけ）
 *   4. ["place-facet", "<面ラベル>"] × 面の数（並び順が面の並び。面 ID は
 *      読み取り側が順序から決定的に作る。nostr/place-definition.ts）
 *   5. ["place-location", "<緯度>,<経度>"]（ピンを置いた場合だけ）
 * content は空（定義は全てタグに載せる）。
 *
 * - 名前が空なら throw、面が1つも無ければ throw（ゲージの測れない場所は作らない）。
 * - 面ラベルは前後の空白を取り除き、空のものは落とす（normalizeFacetLabels）。
 * - placeLocation は検証を通った座標のときだけタグに載せる（写真投稿と同じ流儀）。
 */
export function buildPlaceDefinitionTemplate(input: {
  name: string;
  eraNote?: string;
  facetLabels: readonly string[];
  placeLocation?: { lat: number; lng: number } | null;
  createdAt?: number;
}): EventTemplate {
  const name = input.name.trim();
  if (name === "") {
    throw new Error("場所の名前が入力されていません");
  }
  const facetLabels = normalizeFacetLabels(input.facetLabels);
  if (facetLabels.length === 0) {
    throw new Error("集める面が1つ以上必要です");
  }

  const tags: string[][] = [...buildAutoTags(), [PLACE_NAME_TAG, name]];
  const eraNote = (input.eraNote ?? "").trim();
  if (eraNote !== "") {
    tags.push([PLACE_ERA_TAG, eraNote]);
  }
  for (const label of facetLabels) {
    tags.push([PLACE_FACET_TAG, label]);
  }
  if (
    input.placeLocation != null &&
    isValidPlaceLocation(input.placeLocation.lat, input.placeLocation.lng)
  ) {
    tags.push([
      "place-location",
      formatPlaceLocationValue(input.placeLocation.lat, input.placeLocation.lng),
    ]);
  }

  return {
    kind: 1,
    created_at: input.createdAt ?? nowSec(),
    tags,
    content: "",
  };
}
