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
// 未実装（後続スライス）:
// - 顔マスク（投稿時の顔検出・ぼかし）。足すときはここに処理を連ねる。

import { applyFadeRecoveryToFile } from "./apply-fade-recovery.ts";

/** 前処理の指定。指定の無い処理は適用しない。 */
export interface PreprocessOptions {
  /** 退色復活（色かぶり除去・WB・コントラスト回復）を適用するか。 */
  fadeRecovery?: boolean;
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
  return result;
}
