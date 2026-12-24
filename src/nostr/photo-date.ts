// 写真の日付（撮影日）の正本形式と検証の純粋関数。
//
// 決定事項（kako、2026-12-24）: 日付は写真ごとに付き、必須ではなく、
// 時刻は持たない（日付だけ）。正本形式は "YYYY-MM-DD"。
// この形式は投稿イベントの imeta（nostr/events.ts の taken キー）に載る
// 形式でもあるため、検証は nostr 層に置き、EXIF 読み取り（post/exif.ts）と
// 投稿画面（post/PostComposer.tsx）と読み取り側（browse/parse.ts）が共用する。

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** うるう年かどうか。 */
function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** その年月にある日数。月が 1〜12 でなければ 0 を返す。 */
function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 1:
    case 3:
    case 5:
    case 7:
    case 8:
    case 10:
    case 12:
      return 31;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    case 2:
      return isLeapYear(year) ? 29 : 28;
    default:
      return 0;
  }
}

/**
 * "YYYY-MM-DD" 形式で、実在する暦の日付かどうか。
 * 形式が合っていても 2023-02-29 のような存在しない日付は false。
 */
export function isValidPhotoDate(value: string): boolean {
  const match = DATE_ONLY_RE.exec(value);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

// EXIF の日時文字列 "YYYY:MM:DD HH:MM:SS"（区切りは "-" でも可）。
// 時刻部分は読み捨てるため、日付部分だけを捕まえる。
const EXIF_DATETIME_RE = /^(\d{4})[:-](\d{2})[:-](\d{2})(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/;

/**
 * EXIF の日時文字列から日付部分だけを取り出し、"YYYY-MM-DD" にする。
 * 時刻部分は保持しない（読み捨てる）。日付として不正な値や、
 * 解釈できない文字列は null を返す。
 */
export function photoDateFromExifDateTime(value: string): string | null {
  const match = EXIF_DATETIME_RE.exec(value.trim());
  if (match === null) return null;
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  return isValidPhotoDate(date) ? date : null;
}
