// 画像デコードと寸法・JPEG 化の共通処理（ブラウザ専用アダプタ）。
//
// 退色復活（apply-fade-recovery.ts）と顔マスク（apply-face-mask.ts）で、
// 「File → デコード（EXIF 回転を明示適用）→ 長辺上限に縮小 → Canvas →
// JPEG の File」の前後処理が同じため、ここに寄せる。形式・品質は hanoba の
// 画像まわりの流儀に合わせる（JPEG / quality 0.85、toBlob を Promise 化し
// null は reject）。

/** 処理後の JPEG 品質（hanoba の renderSquareImage と同じ 0.85）。 */
export const JPEG_QUALITY = 0.85;

/** 処理前に縮小する長辺の上限（hanoba の MAX_OUTPUT_EDGE と同じ 1440）。 */
export const MAX_LONG_EDGE = 1440;

/** 元ファイル名の拡張子を .jpg に替えた名前を返す。 */
export function jpegFileName(name: string): string {
  const base = name.replace(/\.[^.]*$/, "");
  return `${base === "" ? "photo" : base}.jpg`;
}

/**
 * 画像をデコードして描画元にする。createImageBitmap があればそれを優先し、
 * EXIF Orientation の適用を imageOrientation: "from-image" で明示する
 * （ブラウザ既定の解釈に任せない）。
 */
export async function loadImageSource(
  file: File,
): Promise<CanvasImageSource & { width: number; height: number }> {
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
export function cappedSize(
  width: number,
  height: number,
): { width: number; height: number } {
  const longEdge = Math.max(width, height);
  if (longEdge <= MAX_LONG_EDGE) return { width, height };
  const scale = MAX_LONG_EDGE / longEdge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** 2D コンテキスト付きの Canvas を作る。取れなければ throw。 */
export function createCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx === null) {
    throw new Error("2D コンテキストを取得できませんでした");
  }
  return { canvas, ctx };
}

/** Canvas を JPEG の File にする。toBlob が null なら reject。 */
export async function canvasToJpegFile(
  canvas: HTMLCanvasElement,
  sourceName: string,
  lastModified: number,
): Promise<File> {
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
  return new File([blob], jpegFileName(sourceName), {
    type: "image/jpeg",
    lastModified,
  });
}
