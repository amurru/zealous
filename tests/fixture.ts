import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface Fixture {
  root: string;
  dashDocset: string;
  zdashDocset: string;
  cleanup: () => void;
}

function write(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function createDashDocset(root: string): string {
  const docsetDir = path.join(root, "Widget_Dash.docset");
  const resources = path.join(docsetDir, "Contents", "Resources");
  const documents = path.join(resources, "Documents");
  write(path.join(docsetDir, "meta.json"), JSON.stringify({ title: "Widget Dash", name: "Widget" }));
  write(
    path.join(documents, "index.html"),
    `<!doctype html><html><head><title>Widget Library</title></head><body>
      <h1>Widget Library</h1>
      <p>Everything about widgets, gadgets and their configuration.</p>
      <h2 id="installation">Installation</h2>
      <p>Install with <code>npm install widget</code> and import the gadget factory.</p>
      <h2 id="usage">Usage</h2>
      <pre><code>const widget = createWidget({ size: 3 });</code></pre>
    </body></html>`,
  );
  write(
    path.join(documents, "guides", "api.html"),
    `<!doctype html><html><head><title>Widget API</title></head><body>
      <h1>Widget API</h1>
      <p>The widget API exposes factories for building gadgets.</p>
      <h2 id="create">createWidget()</h2>
      <p>Creates a widget with the given options. Returns a gadget instance.</p>
      <h2 id="render">render()</h2>
      <p>Renders the widget into a DOM node.</p>
    </body></html>`,
  );

  const db = new DatabaseSync(path.join(resources, "docSet.dsidx"));
  db.exec(`
    CREATE TABLE searchIndex(id INTEGER PRIMARY KEY, name TEXT, type TEXT, path TEXT);
    CREATE UNIQUE INDEX anchor ON searchIndex (name, type, path);
    INSERT INTO searchIndex(name, type, path) VALUES ('Widget Library', 'Guide', 'index.html');
    INSERT INTO searchIndex(name, type, path) VALUES ('createWidget', 'Function', 'guides/api.html#create');
    INSERT INTO searchIndex(name, type, path) VALUES ('render', 'Method', '<dash_entry_name=render><dash_entry_menuDescription=Widget>guides/api.html#render');
    INSERT INTO searchIndex(name, type, path) VALUES ('Widget Homepage', 'Guide', 'https://example.com/widgets');
  `);
  db.close();
  return docsetDir;
}

function createZdashDocset(root: string): string {
  const docsetDir = path.join(root, "Widget_ZDash.docset");
  const resources = path.join(docsetDir, "Contents", "Resources");
  const documents = path.join(resources, "Documents");
  write(path.join(docsetDir, "meta.json"), JSON.stringify({ title: "Widget ZDash", name: "Widget" }));
  write(
    path.join(documents, "config.html"),
    `<!doctype html><html><head><title>WidgetConfig</title></head><body>
      <h1>WidgetConfig</h1>
      <p>Configuration object for widgets.</p>
      <h2 id="options">options</h2>
      <p>Options accepted by the widget constructor.</p>
      <h2 id="timeout">timeout</h2>
      <p>Timeout in milliseconds before the widget gives up.</p>
    </body></html>`,
  );

  const db = new DatabaseSync(path.join(resources, "docSet.dsidx"));
  db.exec(`
    CREATE TABLE token(name TEXT, type TEXT, path TEXT, anchor TEXT);
    CREATE VIEW searchIndex AS SELECT name, type, path, anchor AS fragment FROM token;
    INSERT INTO token VALUES ('WidgetConfig', 'Class', 'config.html', 'options');
    INSERT INTO token VALUES ('WidgetConfig.timeout', 'Property', 'config.html', 'timeout');
  `);
  db.close();
  return docsetDir;
}

/** Build a temporary Zeal library with one Dash and one ZDash docset. */
export function createFixture(): Fixture {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "zealous-test-"));
  return {
    root,
    dashDocset: createDashDocset(root),
    zdashDocset: createZdashDocset(root),
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}
