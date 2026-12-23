// 画像の前処理フック（差し込み口）。
//
// 投稿フロー（PostComposer）はアップロード前に必ずこの関数を通す。前処理を
// 足すときは呼び出し側を触らず、ここの実装を差し替えるだけで差し込める。
//
// 実装済み:
// - 退色復活（スライス7）: options.fadeRecovery が true のとき、
//   src/revive/fade-recovery.ts の純粋関数で色かぶり除去・コントラスト回復を
//   行い、Canvas 経由で JPEG 化した File を返す（適用は
//   src/post/apply-fade-recovery.ts）。
// - 顔マスク（スライス8）: options.faceMaskRects に有効な矩形が1つでも
//   あるとき、src/revive/face-mask.ts の純粋関数でモザイクを焼き込んだ
//   JPEG の File を返す（適用は src/post/apply-face-mask.ts）。
// 適用順は「退色復活 → 顔マスク」。顔矩形は退色復活後の画像（長辺上限に
// 縮小された寸法）の座標系で渡すこと。顔マスクは既定 ON の処理であり、
// 投稿経路では「有効な矩形がある限り必ずここを通る」ことが公開・永続保管の
// 裏づけになる（外せるのは画面で利用者が個別に外した場合だけ）。

import type { FaceRect } from "../revive/face-mask.ts";
import { applyFaceMaskToFile } from "./apply-face-mask.ts";
import { applyFadeRecoveryToFile } from "./apply-fade-recovery.ts";

/** 前処理の指定。指定の無い処理は適用しない。 */
export interface PreprocessOptions {
  /** 退色復活（色かぶり除去・WB・コントラスト回復）を適用するか。 */
  fadeRecovery?: boolean;
  /**
   * 顔マスクを適用する矩形（退色復活後の画像の座標系）。
   * 空配列・未指定なら適用しない。
   */
  faceMaskRects?: readonly FaceRect[];
}

/** アップロード前の画像前処理。options で指定された処理だけを順に適用する。 */
export async function preprocessImage(
  file: File,
  options: PreprocessOptions = {},
): Promise<File> {
  let result = file;
  if (options.fadeRecovery === true) {
    result = await applyFadeRecoveryToFile(result);
  }
  if (options.faceMaskRects !== undefined && options.faceMaskRects.length > 0) {
    result = await applyFaceMaskToFile(result, options.faceMaskRects);
  }
  return result;
}
