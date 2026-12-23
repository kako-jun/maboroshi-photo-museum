// 顔マスクの Canvas 適用と、検出のための下調べ（ブラウザ専用アダプタ）。
//
// 純粋関数は src/revive/face-mask.ts（DOM 非依存）にあり、ここはブラウザ
// 都合の変換だけを担う:
// - probeImageFile: デコード（長辺上限に縮小）した Canvas で顔検出し、
//   処理後画像の寸法と顔矩形（その寸法の座標系）を返す。投稿画面はこれで
//   枠表示と状態表示を作る。
// - applyFaceMaskToFile: 矩形リストのモザイクを焼き込んだ JPEG の File を
//   返す。デコードと縮小の規則は probe と同じ（image-source.ts 共用）ため、
//   probe で得た矩形がそのまま適用先の座標系と一致する。
// 退色復活と組み合わさる場合の適用順は「退色復活 → 顔マスク」で、
// preprocess.ts がその順に連ねる（矩形は退色復活後の画像の座標系）。

import { applyFaceMask, type FaceRect } from "../revive/face-mask.ts";
import { detectFaces } from "./detect-faces.ts";
import {
  canvasToJpegFile,
  cappedSize,
  createCanvas,
  loadImageSource,
} from "./image-source.ts";

/** probeImageFile の結果。faces が null は「自動検出が使えない環境」。 */
export interface ImageProbe {
  /** 処理後画像（長辺上限に縮小後）の幅。 */
  width: number;
  /** 処理後画像の高さ。 */
  height: number;
  /** 検出された顔の矩形（width × height の座標系）。使えない環境では null。 */
  faces: FaceRect[] | null;
}

/**
 * ファイルをデコードし、処理後寸法と顔検出の結果を返す。
 * 検出は縮小後の Canvas に対して行う（FaceDetector への入力も小さくて済む）。
 */
export async function probeImageFile(file: File): Promise<ImageProbe> {
  const source = await loadImageSource(file);
  const size = cappedSize(source.width, source.height);
  const { canvas, ctx } = createCanvas(size.width, size.height);
  ctx.drawImage(source, 0, 0, size.width, size.height);
  const faces = await detectFaces(canvas);
  return { width: size.width, height: size.height, faces };
}

async function convert(file: File, rects: readonly FaceRect[]): Promise<File> {
  const source = await loadImageSource(file);
  const size = cappedSize(source.width, source.height);
  const { canvas, ctx } = createCanvas(size.width, size.height);
  ctx.drawImage(source, 0, 0, size.width, size.height);

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const masked = applyFaceMask(imageData.data, canvas.width, canvas.height, rects);
  imageData.data.set(masked);
  ctx.putImageData(imageData, 0, 0);

  return canvasToJpegFile(canvas, file.name, file.lastModified);
}

/**
 * 顔マスク（モザイク）を焼き込んだ JPEG の File を返す。失敗時は、
 * すべてのマスクを外せばそのまま投稿できる旨（回避策）を添えたエラーにする。
 */
export async function applyFaceMaskToFile(
  file: File,
  rects: readonly FaceRect[],
): Promise<File> {
  try {
    return await convert(file, rects);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "不明なエラー";
    throw new Error(
      `顔マスクの処理に失敗しました: ${detail}。すべてのマスクを外すと投稿できます。`,
    );
  }
}
