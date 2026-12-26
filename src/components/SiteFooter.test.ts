import { describe, expect, it } from "vitest";
import { BUILD_DATE, NOSTALGIC_COUNTER_ID } from "../data/build-info.ts";
import footerSrc from "./SiteFooter.astro?raw";
import homePanelSrc from "./panels/HomePanel.astro?raw";
import mapPanelSrc from "./panels/MapPanel.astro?raw";
import mePanelSrc from "./panels/MePanel.astro?raw";
import postPanelSrc from "./panels/PostPanel.astro?raw";
import searchPanelSrc from "./panels/SearchPanel.astro?raw";
import placeIndexSrc from "../pages/place/index.astro?raw";
import placeDetailSrc from "../pages/place/[id].astro?raw";

// スライス33: フッタのカウンタとバージョンを、他のアプリ（theo-hayami /
// hanoba）と同じ作法で固定する。スライス36: カウンタの「○人が訪れた」と
// いう文言（theo-hayami と同じ）もここで固定する。スライス37: フッタは
// トップページ（タイトルページ）だけに出す（他のページには出さない）。
// スライス49のタブシェル化で、トップページの body 中身は
// components/panels/HomePanel.astro に移ったため、フッタの置き場も
// そちらで固定する（出すのは場所タブのパネルだけ、という作法は不変）。
// .astro の frontmatter は vitest で直接実行できないため、hanoba の
// SiteFooter.test.ts と同じくソース文字列で検証する（このリポには
// @types/node が無いため、?raw インポートで読む）。

const OTHER_PAGES: Array<[string, string]> = [
  ["地図パネル", mapPanelSrc],
  ["マイページパネル", mePanelSrc],
  ["投稿パネル", postPanelSrc],
  ["探すパネル", searchPanelSrc],
  ["汎用の場所ページ", placeIndexSrc],
  ["場所ページ", placeDetailSrc],
];

describe("SiteFooter（スライス33）", () => {
  it("カウンタは発行済み ID の Nostalgic counter（total / text）", () => {
    expect(NOSTALGIC_COUNTER_ID).toBe("maboroshi-photo-museum-eafbecdf");
    expect(footerSrc).toContain("<nostalgic-counter");
    expect(footerSrc).toContain("id={NOSTALGIC_COUNTER_ID}");
    expect(footerSrc).toContain('type="total"');
    expect(footerSrc).toContain('format="text"');
  });

  it("カウンタには「○人が訪れた」の文言が付く（スライス36）", () => {
    // frontmatter のコメントではなく、<footer> のマークアップ自体を検証する。
    const body = footerSrc.slice(footerSrc.indexOf("<footer"));
    const counterStart = body.indexOf("<nostalgic-counter");
    const counterEnd = body.indexOf("</nostalgic-counter>");
    expect(counterStart).toBeGreaterThanOrEqual(0);
    expect(counterEnd).toBeGreaterThan(counterStart);
    // 数字（カウンタ部品）の直後に「人が訪れた」が続く。前置きのラベルは付けない。
    expect(body.indexOf("人が訪れた", counterEnd)).toBeGreaterThan(counterEnd);
    expect(body).not.toContain("来館者");
  });

  it("読み込みは素の is:inline スクリプトタグ（visit.js）", () => {
    expect(footerSrc).toContain(
      '<script is:inline src="https://nostalgic.llll-ll.com/components/visit.js" defer></script>',
    );
  });

  it("版表示はビルド日 vYYYY-MM-DD（右端）", () => {
    expect(footerSrc).toContain("v{BUILD_DATE}");
    // テスト文脈では define が無いため "dev"、ビルド時は日付が入る。
    expect(BUILD_DATE === "dev" || /^\d{4}-\d{2}-\d{2}$/.test(BUILD_DATE)).toBe(true);
  });

  it("カウンタ（左）→版表示（右）の順で並ぶ", () => {
    // 両端配置（flex + space-between）は global.css の .site-footer が担う。
    // vitest は CSS インポートを空に差し替えるため、ここでは並び順だけを固定し、
    // CSS の実在はビルド成果物で確認する。
    expect(footerSrc).toContain('class="site-footer"');
    expect(footerSrc).toContain('class="site-footer-counter"');
    expect(footerSrc).toContain('class="site-footer-version"');
    expect(footerSrc.indexOf("site-footer-counter")).toBeLessThan(
      footerSrc.indexOf("site-footer-version"),
    );
  });

  it("トップページ（場所タブのパネル）にだけフッタが1回出る（スライス37）", () => {
    expect(homePanelSrc.match(/<SiteFooter \/>/g)).toHaveLength(1);
  });

  it.each(OTHER_PAGES)("%s にはフッタを出さない（スライス37）", (_name, src) => {
    expect(src).not.toContain("SiteFooter");
  });
});
