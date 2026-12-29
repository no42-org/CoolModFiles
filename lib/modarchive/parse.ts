/*
 * Copyright 2026 Ronny Trommer <ronny@no42.org>
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// HTML parsers for modarchive.org chart and drill-in pages. Selectors
// were derived from the actual rendered HTML in 2026-05; if modarchive
// restructures their templates, update the selectors here in one place.
//
// URL → page-shape mapping:
//   index.php?request=view_chart&query=tophits        — mod chart
//   index.php?request=view_chart&query=topfavourites  — mod chart
//   index.php?request=view_chart&query=topscore       — mod chart
//   index.php?request=view_top_favourites             — mod chart (alt URL form)
//   index.php?request=view_chart&query=topartists     — people chart (artists)
//   index.php?request=view_chart&query=topmembers     — people chart (members)
//   modules.php?<artistid>                            — artist drill-in
//                                                       (302 → view_artist_modules)
//   member.php?<memberid>                             — member drill-in
//                                                       (302 → view_member)
//
// All chart pages return ~40 items per page, paginated up to 25 pages.
// We fetch page 1 only — explicit v1 scope.

import { selectAll, selectOne } from "css-select";
import type { AnyNode, Element } from "domhandler";
import {
  getParent,
  nextElementSibling,
  prevElementSibling,
  textContent,
} from "domutils";
import { parseDocument } from "htmlparser2";
import type {
  Genre,
  GenreCategory,
  ModItem,
  Pagination,
  PersonItem,
} from "./types";

type Root = AnyNode | AnyNode[];

// Descendants of `root` matching `selector`, in document order.
function findAll(selector: string, root: Root): Element[] {
  return selectAll<AnyNode, Element>(selector, root);
}

// Trimmed text of the first descendant of `root` matching `selector`.
// Empty when nothing matches or `root` is null.
function findText(selector: string, root: Root | null): string {
  const el = root && selectOne<AnyNode, Element>(selector, root);
  return el ? textContent(el).trim() : "";
}

// Nearest ancestor of `el` with the given tag name.
function ancestor(el: Element, tag: string): Element | null {
  let node = getParent(el);
  while (node && !("name" in node && node.name === tag)) {
    node = getParent(node as Element);
  }
  return node as Element | null;
}

// Text of the `span.module-listing` in the table cell after the one holding `el`.
function nextCellListing(el: Element): string {
  const cell = ancestor(el, "td");
  const next = cell && nextElementSibling(cell);
  return next?.name === "td" ? findText("span.module-listing", next) : "";
}

// Rank from the `<h1 class="chart-listing-title">#N</h1>` in the row holding `el`.
function rowRank(el: Element): number | undefined {
  const m = findText("h1.chart-listing-title", ancestor(el, "tr")).match(
    /(\d+)/
  );
  return m ? Number(m[1]) : undefined;
}

// Pagination on chart pages is rendered as a strip of `<a>` tags whose
// hrefs include `&page=N#mods` (or `?page=N` etc). The currently active
// page uses class `pagination-selected`. Total pages = max page number
// referenced anywhere in the strip. If no pagination markup is found,
// assume single-page result.
export function parsePagination(html: string): Pagination {
  const doc = parseDocument(html);
  const seen = new Set<number>();
  let active = 1;
  findAll("a", doc).forEach((el) => {
    const href = el.attribs.href ?? "";
    const m = href.match(/[?&]page=(\d+)/);
    if (!m) return;
    const n = Number(m[1]);
    if (!Number.isFinite(n) || n <= 0) return;
    seen.add(n);
    if (el.attribs.class?.includes("pagination-selected")) {
      active = n;
    }
  });
  if (seen.size === 0) return { page: 1, totalPages: 1 };
  const totalPages = Math.max(...seen);
  return { page: active, totalPages };
}

function extractIdFromHref(href: string): number | null {
  // Matches `module.php?12345` / `modules.php?67890` / `member.php?13579`.
  const m = href.match(/[?](\d+)/);
  return m ? Number(m[1]) : null;
}

// Mod-chart pages share the same row shape:
//   <a class="chart-listing-title" href="module.php?<id>">TITLE</a>
//   <span class="chart-listing">FILENAME.ext</span>
//   <h1 class="chart-listing-title">#N</h1>           ← rank, in a sibling td
export function parseModChart(html: string): ModItem[] {
  const doc = parseDocument(html);
  const items: ModItem[] = [];
  findAll("a.chart-listing-title", doc).forEach((el) => {
    const href = el.attribs.href ?? "";
    if (!href.startsWith("module.php?")) return;
    const id = extractIdFromHref(href);
    if (id === null) return;
    const title = textContent(el).trim();
    // Filename lives in the same <td> in a `<span class="chart-listing">`.
    const filename =
      findText("span.chart-listing", ancestor(el, "td")) || undefined;
    items.push({ id, title, filename, rank: rowRank(el) });
  });
  return items;
}

// People-chart pages (topartists, topmembers) share the same row shape but
// link to either `modules.php?<id>` (artists) or `member.php?<id>` (members).
export function parsePeopleChart(
  html: string,
  expected: "artists" | "members"
): PersonItem[] {
  const doc = parseDocument(html);
  const prefix = expected === "artists" ? "modules.php?" : "member.php?";
  const items: PersonItem[] = [];
  findAll("a.chart-listing-title", doc).forEach((el) => {
    const href = el.attribs.href ?? "";
    if (!href.startsWith(prefix)) return;
    const id = extractIdFromHref(href);
    if (id === null) return;
    const name = textContent(el).trim();
    items.push({ id, name, rank: rowRank(el) });
  });
  return items;
}

// Genres index page (`index.php?request=view_genres`). The page
// arranges genres under category headings:
//   <h1>Alternative</h1>
//   <ul class="genres">
//     <li class="genres">
//       <a class="genres" href="index.php?query=48&request=search&search_type=genre">
//         Alternative</a> (649)
//     </li>
//     ...
//   </ul>
export function parseGenres(html: string): GenreCategory[] {
  const doc = parseDocument(html);
  const categories: GenreCategory[] = [];
  findAll("ul.genres", doc).forEach((ul) => {
    // The category name is the nearest <h1> sibling before the <ul>.
    let header = prevElementSibling(ul);
    while (header && header.name !== "h1") header = prevElementSibling(header);
    const headerText = header ? textContent(header).trim() : "";
    if (!headerText) return;
    const genres: Genre[] = [];
    findAll("li.genres", ul).forEach((li) => {
      const a = selectOne<AnyNode, Element>("a.genres", li);
      if (!a) return;
      const href = a.attribs.href ?? "";
      const m = href.match(/query=(\d+)/);
      if (!m) return;
      const id = Number(m[1]);
      const name = textContent(a).trim();
      // Count is in the trailing " (NNN)" text node after the </a>.
      const liText = textContent(li).trim();
      const countMatch = liText.match(/\((\d+)\)\s*$/);
      const count = countMatch ? Number(countMatch[1]) : undefined;
      genres.push({ id, name, count });
    });
    if (genres.length > 0) {
      categories.push({ name: headerText, genres });
    }
  });
  return categories;
}

// Genre search results (`index.php?query=<id>&request=search&search_type=genre`).
// Each mod row uses the search-results layout:
//   <a class="standard-link" href="index.php?request=view_by_moduleid&query=<id>"
//      title="Track Title">filename.ext</a>
//   <span class="module-listing">Track Title</span>
export function parseGenreMods(html: string): ModItem[] {
  const doc = parseDocument(html);
  const items: ModItem[] = [];
  findAll('a.standard-link[href*="view_by_moduleid"]', doc).forEach((el) => {
    const href = el.attribs.href ?? "";
    const m = href.match(/query=(\d+)/);
    if (!m) return;
    const id = Number(m[1]);
    const filename = textContent(el).trim();
    const titleAttr = el.attribs.title?.trim();
    const title = titleAttr || nextCellListing(el) || filename;
    items.push({ id, title, filename });
  });
  return items;
}

// Artist's mod list (`modules.php?<artistid>` redirects to
// `index.php?request=view_artist_modules&query=<artistid>`). Each row:
//   <a class="module-listing" href="module.php?<id>" title="filename.mod">filename.mod</a>
//   <span class="module-listing">Title (Subtitle)</span>
export function parsePersonMods(html: string): ModItem[] {
  const doc = parseDocument(html);
  const items: ModItem[] = [];
  findAll("a.module-listing", doc).forEach((el) => {
    const href = el.attribs.href ?? "";
    if (!href.startsWith("module.php?")) return;
    const id = extractIdFromHref(href);
    if (id === null) return;
    const filename = textContent(el).trim();
    // Title lives in the next sibling <td>'s `<span class="module-listing">`.
    const title = nextCellListing(el) || filename;
    items.push({ id, title, filename });
  });
  return items;
}
