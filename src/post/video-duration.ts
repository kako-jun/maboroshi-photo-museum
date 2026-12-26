// 動画ファイルの長さ（秒）をブラウザで読むアダプタ。
//
// 生成物の投稿（スライス50）で、動画の長さを imeta の duration に
// 載せるために使う（場所ページの時間チップ用）。長さはファイルの
// メタデータからしか分からないため、選択直後に <video> で読み取る。
// 読めない環境・壊れたファイルでは null を返し、投稿は止めない
// （長さは任意の材料。チップが出ないだけ）。

/**
 * 動画ファイルの長さ（秒）を読み取る。画像ファイルや、メタデータが
 * 読めない場合は null。長さが無限（ストリーミング形式等）の場合も null。
 */
export function readVideoDurationSec(file: File): Promise<number | null> {
  if (!file.type.startsWith("video/")) return Promise.resolve(null);
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    const finish = (value: number | null) => {
      URL.revokeObjectURL(url);
      video.removeAttribute("src");
      resolve(value);
    };
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const duration = video.duration;
      finish(Number.isFinite(duration) && duration > 0 ? duration : null);
    };
    video.onerror = () => finish(null);
    video.src = url;
  });
}
