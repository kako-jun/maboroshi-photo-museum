// 写真の日付（撮影年）の正本形式と検証の純粋関数。
//
// 決定事項（kako、2026-12-24）: 日付は写真ごとに付き、必須ではなく、
// 時刻は持たない。
// 決定事項（kako、2026-12-26、スライス50）: 重要なのは「いつの写真か」
// であり、しかも曖昧でよく **年だけでいい**。そのため保存・入力・表示は
// 年だけ（"YYYY"）に統一する。月日を勝手に補って保存すると記録として
// 嘘になるため、年だけを正本形式とする。読み取り側は、スライス15〜49で
// 保存された完全な日付（"YYYY-MM-DD"）の taken も扱い、年だけを取り
// 出して表示する（両形式対応）。
// 検証は nostr 層に置き、EXIF 読み取り（post/exif.ts）と投稿画面
// （post/PostComposer.tsx）と読み取り側（browse/parse.ts）が共用する。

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

const YEAR_ONLY_RE = /^(\d{4})$/;

/**
 * "YYYY" 形式（年だけ）で、実在しうる年かどうか。
 * 4桁の数字で、年が 1 以上であることだけを見る（月日の検証は無い）。
 */
export function isValidPhotoYear(value: string): boolean {
  const match = YEAR_ONLY_RE.exec(value);
  if (match === null) return false;
  return Number(match[1]) >= 1;
}

/**
 * taken の保存値から撮影年（"YYYY"）を取り出す。
 * 年だけ（"YYYY"）と完全な日付（"YYYY-MM-DD"、実在する日付）の
 * 両形式を受け付け、どちらも年だけを返す。それ以外は null。
 * 読み取り側は保存形式によらず年だけを表示するためにこれを使う。
 */
export function photoYearFromTaken(value: string): string | null {
  if (isValidPhotoYear(value)) return value;
  if (isValidPhotoDate(value)) return value.slice(0, 4);
  return null;
}

/**
 * EXIF の日時文字列から年だけ（"YYYY"）を取り出す。
 * 完全な日付として実在しない値（例: 2月31日）の年は採用しない
 * （photoDateFromExifDateTime の検証を通ったものだけを使う）。
 * 解釈できない文字列は null を返す。
 */
export function photoYearFromExifDateTime(value: string): string | null {
  const date = photoDateFromExifDateTime(value);
  return date === null ? null : date.slice(0, 4);
}
