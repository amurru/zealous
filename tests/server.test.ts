import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/server.js";
import { createFixture, type Fixture } from "./fixture.js";

interface TextResult {
  content: Array<{ type: string; text?: string }>;
  isError?: boolean;
}

function resultText(result: unknown): string {
  const typed = result as TextResult;
  return typed.content
    .filter((entry) => entry.type === "text")
    .map((entry) => entry.text ?? "")
    .join("\n");
}

describe("MCP server", () => {
  let fixture: Fixture;
  let client: Client;

  beforeAll(async () => {
    fixture = createFixture();
    const server = createMcpServer({
      docsetPaths: [fixture.root],
      indexFile: path.join(fixture.root, "cache", "index.db"),
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "zealous-test", version: "1.0.0" });
    await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
  });

  afterAll(async () => {
    await client.close();
    fixture.cleanup();
  });

  it("exposes the full tool suite", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "docset_stats",
      "get_page",
      "get_toc",
      "list_docsets",
      "related_symbols",
      "search_docs",
    ]);
  });

  it("searches documentation", async () => {
    const result = await client.callTool({ name: "search_docs", arguments: { query: "createWidget" } });
    expect(resultText(result)).toContain("createWidget");
  });

  it("reads a section of a page", async () => {
    const result = await client.callTool({
      name: "get_page",
      arguments: { docset: "Widget_Dash", path: "guides/api.html", anchor: "create" },
    });
    const text = resultText(result);
    expect(text).toContain("Creates a widget with the given options");
    expect(text).not.toContain("Renders the widget");
  });

  it("lists docsets", async () => {
    const result = await client.callTool({ name: "list_docsets", arguments: {} });
    const text = resultText(result);
    expect(text).toContain("Widget Dash");
    expect(text).toContain("Widget ZDash");
  });

  it("returns a table of contents", async () => {
    const result = await client.callTool({
      name: "get_toc",
      arguments: { docset: "Widget_Dash", path: "index.html" },
    });
    const text = resultText(result);
    expect(text).toContain("Installation (#installation)");
    expect(text).toContain("Usage (#usage)");
  });

  it("finds related symbols", async () => {
    const result = await client.callTool({ name: "related_symbols", arguments: { name: "WidgetConfig" } });
    expect(resultText(result)).toContain("Widget_ZDash");
    expect(resultText(result)).toContain("config.html#options");
  });

  it("reports docset statistics", async () => {
    const result = await client.callTool({ name: "docset_stats", arguments: { docset: "Widget_Dash" } });
    expect(resultText(result)).toContain("Function");
  });

  it("returns a helpful error for unknown docsets", async () => {
    const result = (await client.callTool({
      name: "get_page",
      arguments: { docset: "Nope", path: "index.html" },
    })) as TextResult;
    expect(result.isError).toBe(true);
    expect(resultText(result)).toContain("Available docsets");
  });
});
