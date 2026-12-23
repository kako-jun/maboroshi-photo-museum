// 顔マスク（蘇生エンジン層・純粋関数）。DOM 非依存。
//
// 同意なき他人の顔を、投稿前にクライアント側でモザイク（ピクセル化）して
// 焼き込むためのピクセル変換。顔の「検出」はブラウザ都合の別レイヤ
// （src/post/detect-faces.ts のアダプタと、利用者の手動追加）で矩形として
// 渡され、ここは「矩形リスト → ピクセル配列の変換」だけを担う。
//
// 入力は RGBA のピクセル配列（ImageData.data と同じ並び）と画像の幅・高さ。
// 入力配列は変更せず、常に新しい配列を返す。アルファは一切変更しない。
// 矩形は画像端をはみ出してもよく、画像の範囲内にクリップしてから適用する。
// モザイクの平均は元の入力から取るため、矩形同士が重なっても二重に
// 荒れることはない。統計は完全透明（alpha=0）のピクセルを除く（退色復活と
// 同じ流儀。透明ピクセルの RGB は不定）。

/** マスクする矩形（画像左上原点、ピクセル単位）。 */
export interface FaceRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 顔の大きさに対するモザイクのブロック一辺の既定値。
 * 短辺の 1/8 をブロック一辺にすると、顔はおよそ 8×10 ブロックに潰れて
 * 表情は読めなくなり、頭部らしい輪郭だけが残る。下限は小さな顔でも
 * 潰れるように、上限は大きな顔でブロックが粗くなりすぎないように。
 */
export function mosaicBlockSizeForRect(rect: FaceRect): number {
  const shortSide = Math.min(rect.width, rect.height);
  return Math.min(48, Math.max(4, Math.round(shortSide / 8)));
}

/** 矩形を画像範囲にクリップする。面積が無くなれば null。 */
export function clipRectToImage(
  rect: FaceRect,
  imageWidth: number,
  imageHeight: number,
): FaceRect | null {
  const x0 = Math.max(0, Math.floor(rect.x));
  const y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(imageWidth, Math.ceil(rect.x + rect.width));
  const y1 = Math.min(imageHeight, Math.ceil(rect.y + rect.height));
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * 1つの矩形（クリップ済み）をモザイク化して out へ書き込む。
 * 平均は必ず入力 data から取り、out へは RGB だけを書く（アルファ無変更）。
 * 完全透明ピクセルは平均に数えず、値もそのまま残す。
 */
function mosaicRect(
  data: Uint8ClampedArray,
  out: Uint8ClampedArray,
  imageWidth: number,
  rect: FaceRect,
  blockSize: number,
): void {
  for (let by = rect.y; by < rect.y + rect.height; by += blockSize) {
    for (let bx = rect.x; bx < rect.x + rect.width; bx += blockSize) {
      const bw = Math.min(blockSize, rect.x + rect.width - bx);
      const bh = Math.min(blockSize, rect.y + rect.height - by);
      let count = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      for (let y = by; y < by + bh; y += 1) {
        for (let x = bx; x < bx + bw; x += 1) {
          const i = (y * imageWidth + x) * 4;
          if (data[i + 3] === 0) continue;
          count += 1;
          sumR += data[i] as number;
          sumG += data[i + 1] as number;
          sumB += data[i + 2] as number;
        }
      }
      if (count === 0) continue;
      const r = sumR / count;
      const g = sumG / count;
      const b = sumB / count;
      for (let y = by; y < by + bh; y += 1) {
        for (let x = bx; x < bx + bw; x += 1) {
          const i = (y * imageWidth + x) * 4;
          if (data[i + 3] === 0) continue;
          out[i] = r;
          out[i + 1] = g;
          out[i + 2] = b;
        }
      }
    }
  }
}

/**
 * 矩形リストの内側をモザイク化した新しい配列を返す。
 * 矩形が無い・全て画像の外なら、入力のコピー（無変更）を返す。
 * blockSize を指定すると全矩形でその一辺を使う（既定は矩形ごとに
 * mosaicBlockSizeForRect で決める）。
 */
export function applyFaceMask(
  data: Uint8ClampedArray,
  imageWidth: number,
  imageHeight: number,
  rects: readonly FaceRect[],
  blockSize?: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data);
  for (const rect of rects) {
    const clipped = clipRectToImage(rect, imageWidth, imageHeight);
    if (clipped === null) continue;
    mosaicRect(data, out, imageWidth, clipped, blockSize ?? mosaicBlockSizeForRect(clipped));
  }
  return out;
}
