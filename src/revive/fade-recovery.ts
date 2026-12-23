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

/**
 * 黒点・白点の伸張（コントラスト回復）。
 * チャンネルごとに最小値を 0、最大値を 255 へ線形に引き伸ばす。褪せて
 * 値域が狭まった写真のダイナミックレンジを取り戻す。
 * そのチャンネルの最小=最大（単色）の場合は伸張しない。
 */
export function applyBlackWhiteStretch(data: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data);
  const stats = channelStats(data);
  if (stats.count === 0) return out;

  const rangeR = stats.maxR - stats.minR;
  const rangeG = stats.maxG - stats.minG;
  const rangeB = stats.maxB - stats.minB;
  const scaleR = rangeR === 0 ? 0 : 255 / rangeR;
  const scaleG = rangeG === 0 ? 0 : 255 / rangeG;
  const scaleB = rangeB === 0 ? 0 : 255 / rangeB;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    if (scaleR !== 0) out[i] = ((data[i] as number) - stats.minR) * scaleR;
    if (scaleG !== 0) out[i + 1] = ((data[i + 1] as number) - stats.minG) * scaleG;
    if (scaleB !== 0) out[i + 2] = ((data[i + 2] as number) - stats.minB) * scaleB;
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
