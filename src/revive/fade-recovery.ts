// 退色復活（蘇生エンジン層・純粋関数）。DOM 非依存。
//
// 褪せた写真の「元情報の回復」をクライアント側の古典的画像処理で行う:
//   (a) 色かぶり除去 — グレイ世界仮説によるホワイトバランス補正
//   (b) コントラスト回復 — チャンネルごとの黒点・白点の伸張
// AI が無い色を推測して塗る「再構成」とは別物であり、ここでは入力に無い色を
// 作らない（各チャンネルの単調な変換のみ）。architecture.md の「復元と再構成の
// 区別」に従う。
//
// 入力は RGBA のピクセル配列（ImageData.data と同じ並び）。入力配列は変更せず、
// 常に新しい配列を返す。アルファは一切変更しない。統計（平均・最小・最大）は
// 完全透明（alpha=0）のピクセルを除いて取る（透明ピクセルの RGB は不定で、
// 黒点・平均を引っ張るため）。

/** WB ゲインの安全クランプ範囲。被写体が一色に偏った写真で暴走させない。 */
const MIN_GAIN = 0.5;
const MAX_GAIN = 2;

/**
 * 伸張の黒点・白点に使うパーセンタイル（下側／上側）。最小値・最大値をそのまま
 * 使うと、ほんの数ピクセルの外れ値（真っ黒なゴミ・白飛びした点）で伸張が
 * 潰れるため、分布の裾を少し切り落とした位置を黒点・白点にする。
 */
const LOW_PERCENTILE = 0.005;
const HIGH_PERCENTILE = 0.995;

/**
 * パーセンタイル値域（白点−黒点）がこの値以上あるチャンネルは伸張しない。
 * もともと値域が十分広い写真にまで伸張を掛けると、正常な写真に新たな
 * 色かぶりを作ってしまうため、値域が広いチャンネルはそのままにする。
 */
const WIDE_RANGE_THRESHOLD = 192;

interface ChannelStats {
  /** alpha>0 のピクセル数。 */
  count: number;
  meanR: number;
  meanG: number;
  meanB: number;
  minR: number;
  minG: number;
  minB: number;
  maxR: number;
  maxG: number;
  maxB: number;
}

function channelStats(data: Uint8ClampedArray): ChannelStats {
  let count = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let minR = 255;
  let minG = 255;
  let minB = 255;
  let maxR = 0;
  let maxG = 0;
  let maxB = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    count += 1;
    const r = data[i] as number;
    const g = data[i + 1] as number;
    const b = data[i + 2] as number;
    sumR += r;
    sumG += g;
    sumB += b;
    if (r < minR) minR = r;
    if (g < minG) minG = g;
    if (b < minB) minB = b;
    if (r > maxR) maxR = r;
    if (g > maxG) maxG = g;
    if (b > maxB) maxB = b;
  }
  return {
    count,
    meanR: count === 0 ? 0 : sumR / count,
    meanG: count === 0 ? 0 : sumG / count,
    meanB: count === 0 ? 0 : sumB / count,
    minR,
    minG,
    minB,
    maxR,
    maxG,
    maxB,
  };
}

function clampGain(gain: number): number {
  return Math.min(MAX_GAIN, Math.max(MIN_GAIN, gain));
}

/**
 * グレイ世界仮説によるホワイトバランス補正。
 * 「画面全体の平均はグレイであるはず」という仮説で、各チャンネルの平均が
 * 三チャンネルの平均（グレイ）に一致するようゲインを掛け、色かぶりを取る。
 *
 * 退化入力では補正を諦めて入力のコピーをそのまま返す:
 * - 不透明ピクセルが無い
 * - いずれかのチャンネルの平均が 0（真っ黒なチャンネルがあると仮説が立たない）
 */
export function applyGrayWorldWhiteBalance(data: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data);
  const { count, meanR, meanG, meanB } = channelStats(data);
  if (count === 0) return out;
  if (meanR === 0 || meanG === 0 || meanB === 0) return out;

  const gray = (meanR + meanG + meanB) / 3;
  const gainR = clampGain(gray / meanR);
  const gainG = clampGain(gray / meanG);
  const gainB = clampGain(gray / meanB);
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    out[i] = (data[i] as number) * gainR;
    out[i + 1] = (data[i + 1] as number) * gainG;
    out[i + 2] = (data[i + 2] as number) * gainB;
  }
  return out;
}

interface ChannelRange {
  /** 黒点（LOW_PERCENTILE の値）。 */
  lo: number;
  /** 白点（HIGH_PERCENTILE の値）。 */
  hi: number;
}

/** ヒストグラムから、累積が count × p に達する最初の値を返す。 */
function percentileValue(hist: Uint32Array, count: number, p: number): number {
  const target = Math.max(1, Math.ceil(count * p));
  let acc = 0;
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v] as number;
    if (acc >= target) return v;
  }
  return 255;
}

/** チャンネルごとのパーセンタイル黒点・白点をヒストグラムから取る。 */
function channelPercentileRanges(
  data: Uint8ClampedArray,
): { count: number; r: ChannelRange; g: ChannelRange; b: ChannelRange } | null {
  const histR = new Uint32Array(256);
  const histG = new Uint32Array(256);
  const histB = new Uint32Array(256);
  let count = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    count += 1;
    histR[data[i] as number] = (histR[data[i] as number] as number) + 1;
    histG[data[i + 1] as number] = (histG[data[i + 1] as number] as number) + 1;
    histB[data[i + 2] as number] = (histB[data[i + 2] as number] as number) + 1;
  }
  if (count === 0) return null;
  const range = (hist: Uint32Array): ChannelRange => ({
    lo: percentileValue(hist, count, LOW_PERCENTILE),
    hi: percentileValue(hist, count, HIGH_PERCENTILE),
  });
  return { count, r: range(histR), g: range(histG), b: range(histB) };
}

/**
 * 1チャンネル分の伸張変換（黒点と scale）。伸張しない場合は null:
 * - 黒点=白点（単色）の場合
 * - パーセンタイル値域が WIDE_RANGE_THRESHOLD 以上（もともと十分広い）場合
 */
function stretchTransform(range: ChannelRange): { lo: number; scale: number } | null {
  const span = range.hi - range.lo;
  if (span === 0) return null;
  if (span >= WIDE_RANGE_THRESHOLD) return null;
  return { lo: range.lo, scale: 255 / span };
}

/**
 * 黒点・白点の伸張（コントラスト回復）。
 * チャンネルごとに黒点を 0、白点を 255 へ線形に引き伸ばす。褪せて値域が
 * 狭まった写真のダイナミックレンジを取り戻す。黒点・白点は最小値・最大値
 * ではなくパーセンタイル（0.5%／99.5%）で取り、外れ値ピクセルの影響を抑える。
 * 値域がもともと十分広いチャンネルは伸張しない（正常な写真を動かさない）。
 */
export function applyBlackWhiteStretch(data: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data);
  const ranges = channelPercentileRanges(data);
  if (ranges === null) return out;

  const tR = stretchTransform(ranges.r);
  const tG = stretchTransform(ranges.g);
  const tB = stretchTransform(ranges.b);
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    if (tR !== null) out[i] = ((data[i] as number) - tR.lo) * tR.scale;
    if (tG !== null) out[i + 1] = ((data[i + 1] as number) - tG.lo) * tG.scale;
    if (tB !== null) out[i + 2] = ((data[i + 2] as number) - tB.lo) * tB.scale;
  }
  return out;
}

/**
 * 退色復活の本体。WB 補正 → コントラスト回復の順に適用した新しい配列を返す。
 * 伸張の統計は WB 後の値で取り直す（かぶりを取ってから値域を広げる）。
 */
export function recoverFade(data: Uint8ClampedArray): Uint8ClampedArray {
  return applyBlackWhiteStretch(applyGrayWorldWhiteBalance(data));
}
