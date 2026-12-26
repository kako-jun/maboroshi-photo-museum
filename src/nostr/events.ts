// イベントテンプレート構築の純粋関数。署名・送信はしない（keys / client の責務）。

import { GENERATED_KIND_AI, GENERATED_TAG } from "./generated.ts";
import { isValidPhotoYear } from "./photo-date.ts";
import { PLACE_EDIT_TAG, PLACE_ERA_TAG, PLACE_NAME_TAG } from "./place-definition.ts";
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
 * 褒める（NIP-25 の kind:7 リアクション）のテンプレートを構築する（スライス51）。
 *
 * タグは [["e", "<対象の投稿ID>"], ["p", "<投稿者の公開鍵>"]]、content は "+"
 * （hanoba の buildReactionTemplate と同じ形）。数え方（1人1つ・最新の
 * 反応を採用・否定は数えない）は browse/reactions.ts の責務。
 *
 * - 対象の投稿 ID が空なら throw。
 * - 投稿者の公開鍵が空なら throw。
 */
export function buildReactionTemplate(
  targetEventId: string,
  targetPubkey: string,
  createdAt?: number,
): EventTemplate {
  if (targetEventId === "") throw new Error("褒める先の投稿がありません");
  if (targetPubkey === "") throw new Error("褒める先の投稿者がありません");
  return {
    kind: 7,
    created_at: createdAt ?? nowSec(),
    tags: [
      ["e", targetEventId],
      ["p", targetPubkey],
    ],
    content: "+",
  };
}

/**
 * コメント（kind:1 リプライ）のテンプレートを構築する（スライス51）。
 *
 * 作品（写真・生成物の投稿）にぶら下がる返信で、タグの並びは:
 *   1. ["e", "<親の投稿ID>", "", "root"]（NIP-10 の root マーカー）
 *   2. 自動付与タグ（buildAutoTags: t / client。hanoba の返信と同じく
 *      アプリのタグを載せる。読み取り側は e タグで引くため、写真投稿の
 *      パースには混ざらない＝parse.ts が e タグ付きを投稿として扱わない）
 * content はコメント本文（前後の空白は除く）。
 *
 * - 本文が空なら throw。
 * - 親の投稿 ID が空なら throw。
 */
export function buildReplyTemplate(
  content: string,
  parentEventId: string,
  createdAt?: number,
): EventTemplate {
  const trimmed = content.trim();
  if (trimmed === "") {
    throw new Error("コメントを入力してください");
  }
  if (parentEventId === "") {
    throw new Error("コメント先の投稿がありません");
  }
  return {
    kind: 1,
    created_at: createdAt ?? nowSec(),
    tags: [["e", parentEventId, "", "root"], ...buildAutoTags()],
    content: trimmed,
  };
}

/**
 * 削除（NIP-09 の kind:5）のテンプレートを構築する。
 * 自分の褒め（kind:7）の取り消しと、自分のコメント（kind:1）の削除に使う。
 * タグは対象ごとに ["e", "<イベントID>"] を並べる。
 *
 * - 対象が0件なら throw。
 */
export function buildDeletionTemplate(eventIds: readonly string[], createdAt?: number): EventTemplate {
  if (eventIds.length === 0) {
    throw new Error("削除する対象がありません");
  }
  return {
    kind: 5,
    created_at: createdAt ?? nowSec(),
    tags: eventIds.map((id) => ["e", id]),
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

/** 投稿するメディア1点ぶんの情報。imeta（NIP-92）の材料になる。 */
export interface PostImage {
  url: string;
  /** MIME タイプ（例: "image/jpeg" / "video/mp4"）。分かれば imeta の m に載せる。 */
  mime?: string;
  /**
   * 撮影年（"YYYY"、年だけ）。写真ごとに付く任意項目で、正本形式の
   * 年のときだけ imeta の taken に載せる（不正な年は保存しない。
   * 検証は photo-date.ts の isValidPhotoYear）。生成物には付けない
   * （generated の投稿では、渡されても載せない）。
   */
  date?: string;
  /**
   * 動画の長さ（秒）。動画のときだけ意味を持ち、整数秒に丸めて
   * 1 以上になるときだけ imeta の duration に載せる（場所ページの
   * 時間チップ用。丸めて 0 になる長さは載せない）。
   */
  durationSec?: number;
}

/**
 * 写真投稿（kind:1）のテンプレートを構築する。
 *
 * タグの並び:
 *   1. 自動付与タグ（buildAutoTags: t / client）
 *   2. ["place", "<場所ID>"]（必須。ひも付け規約の正本は docs/architecture.md）
 *   3. ["generated", "ai"]（生成物の投稿だけ。スライス50。下記参照）
 *   4. ["place-location", "<緯度>,<経度>"]（場所のピンを採用した場合だけ）
 *   5. メディアごとの imeta（NIP-92）: ["imeta", "url <URL>", "m <MIME>"?,
 *      "taken <撮影年>"?, "duration <秒>"?]
 *      taken は撮影年（YYYY、年だけ）がある写真だけに付く。
 *      duration は動画の長さ（整数秒）が分かる場合だけに付く。
 *
 * 投稿は「場所＋写真（＋任意の撮影年）」だけ。写真ごとに属性（写っている
 * 面など）を選ばせるタグは付けない（投稿する人の負担にしない。面の仕様は
 * 2026-12-24 に全廃）。
 *
 * 生成物の投稿（generated = true、スライス50）: 集まった写真をもとに
 * AI で生成した画像・動画の投稿。印 ["generated", "ai"] を付け、
 * 読み取り側が本物の写真と分けて扱えるようにする。生成物には撮影年を
 * 付けず（PostImage.date が渡されても載せない）、場所のピンも残さない
 * （ピンは写真の投稿で採用するもので、生成物をピンの材料にしない）。
 *
 * content は一言（任意・前後の空白は除く）の後にメディア URL を1行ずつ並べる。
 * imeta が読めないクライアントでも本文の URL からメディアが見えるようにするためで、
 * 読み取り側（browse/parse.ts）は imeta を優先し、無ければ本文 URL を使う。
 *
 * - placeId が空なら throw（場所に属さない投稿は作らない）。
 * - メディアが0点なら throw（メディア投稿が本分。文字だけの投稿は作らない）。
 * - placeLocation は場所のピン（座標は場所に付く。写真には付けない）。
 *   検証を通った座標のときだけタグに載せる（不正な座標は保存しない。
 *   検証は place-location.ts の isValidPlaceLocation）。
 */
export function buildPhotoPostTemplate(input: {
  placeId: string;
  caption?: string;
  images: readonly PostImage[];
  placeLocation?: { lat: number; lng: number } | null;
  /** 生成物（AI で生成した画像・動画）の投稿かどうか。 */
  generated?: boolean;
  createdAt?: number;
}): EventTemplate {
  const placeId = input.placeId.trim();
  if (placeId === "") {
    throw new Error("場所が選ばれていません");
  }
  if (input.images.length === 0) {
    throw new Error("写真が選ばれていません");
  }
  const generated = input.generated === true;

  const tags: string[][] = [...buildAutoTags(), ["place", placeId]];
  if (generated) {
    tags.push([GENERATED_TAG, GENERATED_KIND_AI]);
  }
  if (
    !generated &&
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
    if (!generated && image.date !== undefined && isValidPhotoYear(image.date)) {
      imeta.push(`taken ${image.date}`);
    }
    const durationSec =
      image.durationSec !== undefined && Number.isFinite(image.durationSec)
        ? Math.round(image.durationSec)
        : 0;
    if (durationSec > 0) {
      imeta.push(`duration ${durationSec}`);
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
 *   4. ["place-location", "<緯度>,<経度>"]（ピンを置いた場合だけ）
 * content は空（定義は全てタグに載せる）。
 *
 * - 名前が空なら throw。
 * - 定義が持つのは名前・時代メモ・ピンだけ（「集める面」のような
 *   投稿時の選択につながる属性は持たない。2026-12-24 に全廃）。
 * - placeLocation は検証を通った座標のときだけタグに載せる（写真投稿と同じ流儀）。
 */
export function buildPlaceDefinitionTemplate(input: {
  name: string;
  eraNote?: string;
  placeLocation?: { lat: number; lng: number } | null;
  createdAt?: number;
}): EventTemplate {
  const name = input.name.trim();
  if (name === "") {
    throw new Error("場所の名前が入力されていません");
  }

  const tags: string[][] = [...buildAutoTags(), [PLACE_NAME_TAG, name]];
  const eraNote = (input.eraNote ?? "").trim();
  if (eraNote !== "") {
    tags.push([PLACE_ERA_TAG, eraNote]);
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

/**
 * 場所の編集イベント（kind:1）のテンプレートを構築する（スライス35）。
 *
 * 場所の定義イベントは不変なので、名前・時代メモ・ピンの直しは
 * 編集イベントとして別に残し、読み取り側が元の定義へ最新の編集を
 * 上書き適用する（解釈と適用は browse/place-edits.ts、規約の正本は
 * docs/architecture.md の「場所の編集イベント」）。
 * タグの並び:
 *   1. 自動付与タグ（buildAutoTags: t / client）
 *   2. ["place-edit", "<場所ID>"]（必須。編集対象を指す目印）
 *   3. ["place-name", "<場所名>"]（必須。定義イベントと区別は place-edit の有無）
 *   4. ["place-era", "<時代メモ>"]（時代メモがある場合だけ）
 *   5. ["place-location", "<緯度>,<経度>"]（ピンを置く場合だけ）
 * content は空（編集内容は全てタグに載せる）。
 *
 * 編集はスナップショット形式: 編集時点の名前・時代メモ・ピンの全体を
 * 載せる。place-era が無ければ時代メモは空に、place-location が
 * 無ければピンは外れたものとして読み取り側が解釈する。
 * 編集は誰でもできる（追加した本人だけに限らない。みんなで直し合う
 * 前提で、最新の編集が勝つ。kako の訂正、2026-12-24）。
 *
 * - 場所 ID が空なら throw（編集対象の無い編集は作らない）。
 * - 名前が空なら throw（定義イベントと同じ）。
 * - placeLocation は検証を通った座標のときだけタグに載せる（定義イベントと同じ流儀）。
 */
export function buildPlaceEditTemplate(input: {
  placeId: string;
  name: string;
  eraNote?: string;
  placeLocation?: { lat: number; lng: number } | null;
  createdAt?: number;
}): EventTemplate {
  const placeId = input.placeId.trim();
  if (placeId === "") {
    throw new Error("編集する場所が選ばれていません");
  }
  const name = input.name.trim();
  if (name === "") {
    throw new Error("場所の名前が入力されていません");
  }

  const tags: string[][] = [
    ...buildAutoTags(),
    [PLACE_EDIT_TAG, placeId],
    [PLACE_NAME_TAG, name],
  ];
  const eraNote = (input.eraNote ?? "").trim();
  if (eraNote !== "") {
    tags.push([PLACE_ERA_TAG, eraNote]);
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
