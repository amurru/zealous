import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Docset } from "../src/docsets/docset.js";
import { scanDocsets } from "../src/docsets/registry.js";
import { SearchIndex } from "../src/search/index.js";
import { DocsSearch } from "../src/search/search.js";
import { buildMatchQueries, tokenizeQuery } from "../src/search/query.js";
import { createFixture, type Fixture } from "./fixture.js";

describe("query building", () => {
  it("tokenizes identifiers and drops stopwords", () => {
    expect(tokenizeQuery("how do I call createWidget()")).toEqual(["how", "do", "I", "call", "createWidget"]);
    const [andQuery] = buildMatchQueries("how do I create a widget");
    expect(andQuery).toBe('"create" AND "widget"');
  });

  it("falls back to OR and prefix queries", () => {
    const queries = buildMatchQueries("widget configuration");
    expect(queries).toHaveLength(3);
    expect(queries[1]).toBe('"widget" OR "configuration"');
    expect(queries[2]).toBe("widget* OR configuration*");
  });
});

describe("SearchIndex and DocsSearch", () => {
  let fixture: Fixture;
  let docsets: Docset[];
  let index: SearchIndex;
  let search: DocsSearch;

  beforeAll(() => {
    fixture = createFixture();
    docsets = scanDocsets([fixture.root]).map((info) => new Docset(info));
    index = new SearchIndex(path.join(fixture.root, "cache", "index.db"));
    search = new DocsSearch(docsets, index);
  });

  afterAll(() => {
    for (const docset of docsets) docset.close();
    index.close();
    fixture.cleanup();
  });

  it("indexes a docset and skips it when unchanged", () => {
    const dash = docsets.find((docset) => docset.name === "Widget_Dash")!;
    const first = index.indexDocset(dash);
    expect(first).toMatchObject({ indexed: true, pages: 2 });
    const second = index.indexDocset(dash);
    expect(second.indexed).toBe(false);
    expect(second.pages).toBe(2);
  });

  it("finds pages by full text with snippets", () => {
    const hits = index.search('"widget" OR "gadget"', { limit: 10 });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((hit) => hit.path === "index.html")).toBe(true);
    expect(hits[0].snippet).toContain("[");
  });

  it("merges symbol and page hits", () => {
    const results = search.search("createWidget", { limit: 10 });
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].name).toBe("createWidget");
    expect(results[0].path).toBe("guides/api.html");
    expect(results[0].kind).toBe("symbol");
  });

  it("returns exact related symbols across docsets", () => {
    const zdash = docsets.find((docset) => docset.name === "Widget_ZDash")!;
    index.indexDocset(zdash);
    const related = search.related("WidgetConfig");
    expect(related).toHaveLength(1);
    expect(related[0]).toMatchObject({ docset: "Widget_ZDash", type: "Class", fragment: "options" });
  });

  it("filters by docset", () => {
    const dash = docsets.find((docset) => docset.name === "Widget_Dash")!;
    const results = search.search("widget", { docset: dash, limit: 20 });
    expect(results.every((result) => result.docset === "Widget_Dash")).toBe(true);
  });
});
