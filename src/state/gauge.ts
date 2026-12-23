// 復元ゲージの充足判定（純粋関数）。
//
// architecture.md の「定義データと実行時状態の分離」に従い、ここでは
//   定義: 場所定義（必要な面/階/角度の一覧）と写真メタ（属する面）
//   派生: 充足した面の集合・充足率・幻想モード解放判定
// だけを扱い、定義側に進捗を、状態側に場所仕様を焼き込まない。
// 解放条件は「必要な面が全て埋まること」（spec「復元ゲージ」: 満ちると幻想モードを解放）。

/** 場所に必要な面/階/角度ひとつの定義。id は場所内で一意。 */
export interface FacetDefinition {
  id: string;
  label: string;
}

/** 場所の定義（不変）。進捗は持たない。 */
export interface PlaceDefinition {
  id: string;
  name: string;
  facets: readonly FacetDefinition[];
}

/** 投稿された写真のメタ（不変）。どの場所の・どの面を写したかだけを持つ。 */
export interface PhotoMeta {
  id: string;
  placeId: string;
  facetId: string;
}

/** 充足判定の結果（実行時の派生状態）。 */
export interface GaugeStatus {
  /** 埋まった面の ID（定義の並び順）。 */
  filledFacetIds: readonly string[];
  /** まだ埋まっていない面の ID（定義の並び順）。 */
  remainingFacetIds: readonly string[];
  filledCount: number;
  totalCount: number;
  /** 充足率（0〜100 の整数、切り捨て。全充足のときだけ 100 になる）。 */
  percent: number;
  /** あと何面か（= remainingFacetIds の長さ）。 */
  remainingCount: number;
  /** 幻想モード解放 = 必要な面が全て埋まった状態。 */
  isUnlocked: boolean;
}

/**
 * 場所定義と写真メタの集合から復元ゲージの充足状態を導く。
 *
 * - 対象場所（placeId 一致）の写真だけを見る。
 * - 定義に無い面を指す写真は数えない（定義が正）。
 * - 同じ面の写真が何枚あっても充足は1面分（ユニットは枚数でなく進捗）。
 * - 必要な面が0の場所は解放扱いにしない（充足率 0）。
 */
export function computeGauge(definition: PlaceDefinition, photos: readonly PhotoMeta[]): GaugeStatus {
  const knownFacetIds = new Set(definition.facets.map((f) => f.id));
  const filled = new Set<string>();
  for (const photo of photos) {
    if (photo.placeId !== definition.id) continue;
    if (!knownFacetIds.has(photo.facetId)) continue;
    filled.add(photo.facetId);
  }
  const filledFacetIds = definition.facets.filter((f) => filled.has(f.id)).map((f) => f.id);
  const remainingFacetIds = definition.facets.filter((f) => !filled.has(f.id)).map((f) => f.id);
  const totalCount = definition.facets.length;
  const filledCount = filledFacetIds.length;
  const percent = totalCount === 0 ? 0 : Math.floor((filledCount / totalCount) * 100);
  return {
    filledFacetIds,
    remainingFacetIds,
    filledCount,
    totalCount,
    percent,
    remainingCount: remainingFacetIds.length,
    isUnlocked: totalCount > 0 && remainingFacetIds.length === 0,
  };
}
