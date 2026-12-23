// 退色復活の Canvas 適用（ブラウザ専用アダプタ）。
//
// 純粋関数は src/revive/fade-recovery.ts（DOM 非依存）にあり、ここは
// 「File → 画像デコード → Canvas のピクセルへ純粋関数を適用 → JPEG の File」
// というブラウザ都合の変換だけを担う。形式・品質は hanoba の画像まわりの
// 流儀に合わせる（JPEG / quality 0.85、toBlob を Promise 化し null は reject）。

import { recoverFade } from "../revive/fade-recovery.ts";

/** 補正後の JPEG 品質（hanoba の renderSquareImage と同じ 0.85）。 */
const JPEG_QUALITY = 0.85;

/** 元ファイル名の拡張子を .jpg に替えた名前を返す。 */
function jpegFileName(name: string): string {
  const base = name.replace(/\.[^.]*$/, "");
  return `${base === "" ? "photo" : base}.jpg`;
}

/** 画像をデコードして描画元にする。createImageBitmap があればそれを優先する。 */
async function loadImageSource(file: File): Promise<CanvasImageSource & { width: number; height: number }> {
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(file);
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

/**
 * 退色復活を適用した JPEG の File を返す。元の寸法のまま変換する
 * （縮小はしない。配信側の縮小は nostr.build に任せる）。
 */
export async function applyFadeRecoveryToFile(file: File): Promise<File> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (ctx === null) {
    throw new Error("2D コンテキストを取得できませんでした");
  }

  const source = await loadImageSource(file);
  canvas.width = source.width;
  canvas.height = source.height;
  ctx.drawImage(source, 0, 0);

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
