// 退色復活の Canvas 適用（ブラウザ専用アダプタ）。
//
// 純粋関数は src/revive/fade-recovery.ts（DOM 非依存）にあり、ここは
// 「File → 画像デコード → Canvas のピクセルへ純粋関数を適用 → JPEG の File」
// というブラウザ都合の変換だけを担う。デコード・寸法・JPEG 化の共通処理は
// src/post/image-source.ts（顔マスクと共用）。
//
// 解像度は長辺 1440px 上限に縮小してから補正する（hanoba の MAX_OUTPUT_EDGE
// と同じ上限）。配信時は nostr.build がどうせ縮小するので画質上の損は無く、
// 全画素処理のコストとメモリを抑えられる。

import { recoverFade } from "../revive/fade-recovery.ts";
import {
  canvasToJpegFile,
  cappedSize,
  createCanvas,
  loadImageSource,
} from "./image-source.ts";

async function convert(file: File): Promise<File> {
  const source = await loadImageSource(file);
  const size = cappedSize(source.width, source.height);
  const { canvas, ctx } = createCanvas(size.width, size.height);
  ctx.drawImage(source, 0, 0, size.width, size.height);

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const recovered = recoverFade(imageData.data);
  imageData.data.set(recovered);
  ctx.putImageData(imageData, 0, 0);

  return canvasToJpegFile(canvas, file.name, file.lastModified);
}

/**
 * 退色復活を適用した JPEG の File を返す。失敗時は、退色復活を切れば
 * そのまま投稿できる旨（回避策）を添えたエラーにする。
 */
export async function applyFadeRecoveryToFile(file: File): Promise<File> {
  try {
    return await convert(file);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "不明なエラー";
    throw new Error(`退色復活の処理に失敗しました: ${detail}。退色復活を切ると投稿できます。`);
  }
}
