import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { defaultDocsetCandidates, defaultIndexFile, resolveConfig, resolveDocsetPaths } from "../src/config.js";

const ENV_KEYS = ["ZEAL_DOCSETS_PATH", "ZEALOUS_INDEX_PATH"] as const;
const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("resolveDocsetPaths", () => {
  it("uses explicit paths over environment", () => {
    process.env.ZEAL_DOCSETS_PATH = "/from/env";
    expect(resolveDocsetPaths({ docsetPaths: ["/from/flag"] })).toEqual(["/from/flag"]);
  });

  it("reads the environment path list", () => {
    process.env.ZEAL_DOCSETS_PATH = ["/one", "/two"].join(path.delimiter);
    expect(resolveDocsetPaths()).toEqual(["/one", "/two"]);
  });

  it("expands a leading tilde", () => {
    process.env.ZEAL_DOCSETS_PATH = "~/docsets";
    expect(resolveDocsetPaths()).toEqual([path.join(os.homedir(), "docsets")]);
  });

  it("includes the Documents/Zeal fallback in default candidates", () => {
    const candidates = defaultDocsetCandidates();
    expect(candidates).toContain(path.join(os.homedir(), "Documents", "Zeal", "docsets"));
    expect(candidates.length).toBeGreaterThan(0);
  });
});

describe("resolveConfig", () => {
  it("honours explicit index paths", () => {
    const config = resolveConfig({ docsetPaths: ["/docs"], indexFile: "/tmp/index.db" });
    expect(config).toEqual({ docsetPaths: ["/docs"], indexFile: "/tmp/index.db" });
  });

  it("has a platform cache default for the index", () => {
    expect(defaultIndexFile()).toMatch(/index\.db$/);
  });

  it("reads ZEALOUS_INDEX_PATH", () => {
    process.env.ZEALOUS_INDEX_PATH = "/custom/index.db";
    const config = resolveConfig({ docsetPaths: ["/docs"] });
    expect(config.indexFile).toBe("/custom/index.db");
  });
});
