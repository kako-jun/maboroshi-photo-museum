// 顔検出のアダプタ（ブラウザ専用）。
//
// ブラウザの FaceDetector API（Shape Detection API）が使える環境では自動検出
// し、使えない環境では null を返して手動追加に委ねる（検出できない環境で
// 無防備にしないための切り分けは呼び出し側＝投稿画面の責務）。
// FaceDetector の型は lib.dom に無いため、ここで薄く自前宣言する。
// 検出そのものはこの関数に隔離し、テストではモジュールごと差し替えられる。

import { clipRectToImage, type FaceRect } from "../revive/face-mask.ts";

/** FaceDetector が返す顔1件のうち、使う部分だけの薄い型。 */
interface DetectedFaceLike {
  boundingBox: { x: number; y: number; width: number; height: number };
}

interface FaceDetectorLike {
  detect: (source: CanvasImageSource) => Promise<DetectedFaceLike[]>;
}

type FaceDetectorConstructor = new (options?: {
  maxDetectedFaces?: number;
  fastMode?: boolean;
}) => FaceDetectorLike;

declare global {
  interface Window {
    FaceDetector?: FaceDetectorConstructor;
  }
}

/** この環境で FaceDetector が使えるか。 */
export function isFaceDetectorAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.FaceDetector === "function";
}

/**
 * 画像から顔の矩形を検出する。返り値は source のピクセル座標系。
 * - FaceDetector が使えない環境では null（「検出なし」と区別する）。
 * - 使える環境で顔が無ければ空配列。
 * - 検出が例外で落ちたら呼び出し側で扱えるよう、そのまま throw する。
 * 矩形は画像範囲にクリップし、面積の無いものは落とす。
 */
export async function detectFaces(
  source: CanvasImageSource & { width: number; height: number },
): Promise<FaceRect[] | null> {
  if (!isFaceDetectorAvailable()) return null;
  const Detector = window.FaceDetector as FaceDetectorConstructor;
  const detector = new Detector({ maxDetectedFaces: 32, fastMode: false });
  const faces = await detector.detect(source);
  const rects: FaceRect[] = [];
  for (const face of faces) {
    const clipped = clipRectToImage(face.boundingBox, source.width, source.height);
    if (clipped !== null) rects.push(clipped);
  }
  return rects;
}
