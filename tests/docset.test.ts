import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Docset, cleanIndexPath } from "../src/docsets/docset.js";
import { scanDocsets } from "../src/docsets/registry.js";
import { createFixture, type Fixture } from "./fixture.js";

describe("cleanIndexPath", () => {
  it("strips dash markers and splits fragments", () => {
    expect(
      cleanIndexPath("<dash_entry_name=render><dash_entry_menuDescription=Widget>guides/api.html#render"),
    ).toEqual({ path: "guides/api.html", fragment: "render", external: false });
  });

  it("keeps explicit fragments and detects external urls", () => {
    expect(cleanIndexPath("config.html", "timeout")).toEqual({
      path: "config.html",
      fragment: "timeout",
      external: false,
    });
    expect(cleanIndexPath("https://example.com/doc")).toEqual({
      path: "https://example.com/doc",
      fragment: undefined,
      external: true,
    });
  });
});

describe("Docset", () => {
  let fixture: Fixture;
  let docsets: Docset[];

  beforeAll(() => {
    fixture = createFixture();
    docsets = scanDocsets([fixture.root]).map((info) => new Docset(info));
  });

  afterAll(() => {
    for (const docset of docsets) docset.close();
    fixture.cleanup();
  });

  it("scans both docsets with titles from the bundle", () => {
    expect(docsets.map((docset) => docset.name).sort()).toEqual(["Widget_Dash", "Widget_ZDash"]);
  });

  it("detects the Dash table format", () => {
    const docset = docsets.find((candidate) => candidate.name === "Widget_Dash")!;
    expect(docset.format).toBe("dash");
    expect(docset.symbolCount()).toBe(4);
  });

  it("detects the ZDash view format and exposes fragments", () => {
    const docset = docsets.find((candidate) => candidate.name === "Widget_ZDash")!;
    expect(docset.format).toBe("zdash");
    expect(docset.symbolCount()).toBe(2);
    const entries = docset.findSymbols("WidgetConfig.timeout");
    expect(entries[0]).toMatchObject({ name: "WidgetConfig.timeout", type: "Property", fragment: "timeout" });
  });

  it("lists distinct document paths and skips external entries", () => {
    const docset = docsets.find((candidate) => candidate.name === "Widget_Dash")!;
    expect(docset.documentPaths().sort()).toEqual(["guides/api.html", "index.html"]);
  });

  it("guards against path traversal", () => {
    const docset = docsets.find((candidate) => candidate.name === "Widget_Dash")!;
    expect(docset.resolveDocumentPath("index.html")).toBe(
      path.join(fixture.dashDocset, "Contents", "Resources", "Documents", "index.html"),
    );
    expect(docset.resolveDocumentPath("../../docSet.dsidx")).toBeUndefined();
  });

  it("does not throw on malformed percent-encoding", () => {
    const docset = docsets.find((candidate) => candidate.name === "Widget_Dash")!;
    const resolved = docset.resolveDocumentPath("%zz");
    expect(resolved).toBe(
      path.join(fixture.dashDocset, "Contents", "Resources", "Documents", "%zz"),
    );
  });

  it("refuses symlinks that escape the Documents directory", () => {
    const docset = docsets.find((candidate) => candidate.name === "Widget_Dash")!;
    const link = path.join(fixture.dashDocset, "Contents", "Resources", "Documents", "evil.html");
    fs.symlinkSync("/etc/hostname", link);
    expect(docset.resolveDocumentPath("evil.html")).toBeUndefined();
    fs.unlinkSync(link);
  });
});
