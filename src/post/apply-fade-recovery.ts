// 退色復活の Canvas 適用（ブラウザ専用アダプタ）。
//
// 純粋関数は src/revive/fade-recovery.ts（DOM 非依存）にあり、ここは
// 「File → 画像デコード → Canvas のピクセルへ純粋関数を適用 → JPEG の File」
// というブラウザ都合の変換だけを担う。形式・品質は hanoba の画像まわりの
// 流儀に合わせる（JPEG / quality 0.85、toBlob を Promise 化し null は reject）。
//
// 解像度は長辺 1440px 上限に縮小してから補正する（hanoba の MAX_OUTPUT_EDGE
// と同じ上限）。配信時は nostr.build がどうせ縮小するので画質上の損は無く、
// 全画素処理のコストとメモリを抑えられる。

import { recoverFade } from "../revive/fade-recovery.ts";

/** 補正後の JPEG 品質（hanoba の renderSquareImage と同じ 0.85）。 */
const JPEG_QUALITY = 0.85;

/** 補正前に縮小する長辺の上限（hanoba の MAX_OUTPUT_EDGE と同じ 1440）。 */
export const MAX_LONG_EDGE = 1440;

/** 元ファイル名の拡張子を .jpg に替えた名前を返す。 */
function jpegFileName(name: string): string {
  const base = name.replace(/\.[^.]*$/, "");
  return `${base === "" ? "photo" : base}.jpg`;
}

/**
 * 画像をデコードして描画元にする。createImageBitmap があればそれを優先し、
 * EXIF Orientation の適用を imageOrientation: "from-image" で明示する
 * （ブラウザ既定の解釈に任せない）。
 */
async function loadImageSource(file: File): Promise<CanvasImageSource & { width: number; height: number }> {
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(file, { imageOrientation: "from-image" });
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("画像を読み取れませんでした"));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 長辺が上限を超える場合の出力寸法（拡大はしない、縦横比は保つ）。 */
function outputSize(width: number, height: number): { width: number; height: number } {
  const longEdge = Math.max(width, height);
  if (longEdge <= MAX_LONG_EDGE) return { width, height };
  const scale = MAX_LONG_EDGE / longEdge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function convert(file: File): Promise<File> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (ctx === null) {
    throw new Error("2D コンテキストを取得できませんでした");
  }

  const source = await loadImageSource(file);
  const size = outputSize(source.width, source.height);
  canvas.width = size.width;
  canvas.height = size.height;
  ctx.drawImage(source, 0, 0, size.width, size.height);

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const recovered = recoverFade(imageData.data);
  imageData.data.set(recovered);
  ctx.putImageData(imageData, 0, 0);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b === null) {
          reject(new Error("画像の生成に失敗しました（toBlob が null）"));
          return;
        }
        resolve(b);
      },
      "image/jpeg",
      JPEG_QUALITY,
    );
  });

  return new File([blob], jpegFileName(file.name), {
    type: "image/jpeg",
    lastModified: file.lastModified,
  });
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
