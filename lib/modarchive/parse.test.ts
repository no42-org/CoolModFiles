/*
 * Copyright 2026 Ronny Trommer <ronny@no42.org>
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { describe, expect, it } from "vitest";
import {
  parseGenreMods,
  parseGenres,
  parseModChart,
  parsePagination,
  parsePeopleChart,
  parsePersonMods,
} from "./parse";

// Titles are user-supplied on modarchive, so the fixtures cover entities,
// astral characters and stray markup. Cells and rows are left unclosed on
// purpose: browsers accept that and so must the parsers.
const chart = (hrefPrefix: string) => `
  <table>
    <tr>
      <td><h1 class="chart-listing-title">#1</h1>
      <td><a class="chart-listing-title" href="${hrefPrefix}101"> Space &amp; D&eacute;bris </a><br>
        <span class="chart-listing">space.mod</span>
    <tr>
      <td><h1 class="chart-listing-title">#2</h1>
      <td><a class="chart-listing-title" href="${hrefPrefix}102">&lt;b&gt; 🎶 un<b>closed</a>
    <tr>
      <td>no rank
      <td><a class="chart-listing-title" href="other.php?103">wrong link kind</a>
    <tr>
      <td><a class="chart-listing-title" href="${hrefPrefix}104">Unranked</a>
  </table>`;

describe("parsePagination", () => {
  it("reads the active page and the highest page number", () => {
    expect(
      parsePagination(`
        <a href="index.php?request=view_chart&amp;page=1#mods">1</a>
        <a class="pagination pagination-selected" href="?page=2#mods">2</a>
        <a href="?page=25#mods">&gt;&gt;</a>
        <a href="?page=0">ignored</a>
        <a>no href</a>`)
    ).toEqual({ page: 2, totalPages: 25 });
  });

  it("treats a page without pagination as a single page", () => {
    expect(parsePagination("")).toEqual({ page: 1, totalPages: 1 });
  });
});

describe("parseModChart", () => {
  it("reads title, filename and rank per row", () => {
    expect(parseModChart(chart("module.php?"))).toEqual([
      { id: 101, title: "Space & Débris", filename: "space.mod", rank: 1 },
      { id: 102, title: "<b> 🎶 unclosed", filename: undefined, rank: 2 },
      { id: 104, title: "Unranked", filename: undefined, rank: undefined },
    ]);
  });

  it("returns nothing for an empty page", () => {
    expect(parseModChart("")).toEqual([]);
  });
});

describe("parsePeopleChart", () => {
  it.each([
    ["artists", "modules.php?"],
    ["members", "member.php?"],
  ] as const)("reads %s and skips other links", (kind, prefix) => {
    expect(parsePeopleChart(chart(prefix), kind)).toEqual([
      { id: 101, name: "Space & Débris", rank: 1 },
      { id: 102, name: "<b> 🎶 unclosed", rank: 2 },
      { id: 104, name: "Unranked", rank: undefined },
    ]);
  });
});

describe("parseGenres", () => {
  it("groups genres under the nearest preceding heading", () => {
    expect(
      parseGenres(`
        <ul class="genres"><li class="genres"><a class="genres" href="?query=1">No heading</a></ul>
        <h1>Alternative</h1>
        <p>intro</p>
        <ul class="genres">
          <li class="genres"><a class="genres" href="index.php?query=48&request=search">Alternative</a> (649)
          <li class="genres"><a class="genres" href="index.php?query=49&request=search">Drum &amp; Bass</a></li>
          <li class="genres"><a class="genres" href="index.php">no id</a> (1)</li>
        </ul>
        <h1>Empty</h1><ul class="genres"></ul>
        <h1>Dance</h1>
        <ul class="genres"><li class="genres"><a class="genres" href="?query=7">Rave</a> (3)</li></ul>`)
    ).toEqual([
      {
        name: "Alternative",
        genres: [
          { id: 48, name: "Alternative", count: 649 },
          { id: 49, name: "Drum & Bass", count: undefined },
        ],
      },
      { name: "Dance", genres: [{ id: 7, name: "Rave", count: 3 }] },
    ]);
  });
});

describe("parseGenreMods", () => {
  it("prefers the title attribute, then the next cell, then the filename", () => {
    const row = (id: number, attrs: string, next: string) =>
      `<tr><td><a class="standard-link" href="index.php?request=view_by_moduleid&query=${id}" ${attrs}>f${id}.xm</a></td>${next}</tr>`;
    const cell = `<td><span class="module-listing"> From cell </span></td>`;
    expect(
      parseGenreMods(`<table>
        ${row(1, `title="A &amp; B"`, cell)}
        ${row(2, "", cell)}
        ${row(3, "", "")}
        <tr><td><a class="standard-link" href="index.php?query=9">other</a></td></tr>
      </table>`)
    ).toEqual([
      { id: 1, title: "A & B", filename: "f1.xm" },
      { id: 2, title: "From cell", filename: "f2.xm" },
      { id: 3, title: "f3.xm", filename: "f3.xm" },
    ]);
  });
});

describe("parsePersonMods", () => {
  it("reads the title from the next cell and falls back to the filename", () => {
    expect(
      parsePersonMods(`<table>
        <tr><td><a class="module-listing" href="module.php?5">a.mod</a></td>
            <td><span class="module-listing">Title (Subtitle)</span></td></tr>
        <tr><td><a class="module-listing" href="module.php?6">b.mod</a></td></tr>
        <tr><td><a class="module-listing" href="member.php?7">someone</a></td></tr>
      </table>`)
    ).toEqual([
      { id: 5, title: "Title (Subtitle)", filename: "a.mod" },
      { id: 6, title: "b.mod", filename: "b.mod" },
    ]);
  });
});
