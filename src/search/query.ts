/** Build FTS5 MATCH expressions from a natural language query. */

const STOPWORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "do",
  "does",
  "for",
  "from",
  "how",
  "i",
  "in",
  "is",
  "it",
  "of",
  "on",
  "or",
  "the",
  "to",
  "what",
  "when",
  "where",
  "which",
  "with",
]);

export function tokenizeQuery(query: string): string[] {
  return query
    .split(/[^\p{L}\p{N}_.$#:@-]+/u)
    .map((token) => token.replace(/^[._$#:@-]+|[._$#:@-]+$/g, ""))
    .filter((token) => token.length > 0);
}

function quoteForFts(token: string): string {
  // The unicode61 tokenizer splits identifiers on punctuation; a quoted phrase
  // matches the same token sequence.
  const parts = token.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return `"${parts.join(" ").replace(/"/g, '""')}"`;
}

/**
 * Return MATCH expressions in order of decreasing precision:
 * all meaningful tokens (AND), then any token (OR), then prefix matching.
 */
export function buildMatchQueries(query: string): string[] {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) return [];

  const meaningful = tokens.filter((token) => token.length > 1 && !STOPWORDS.has(token.toLowerCase()));
  const primary = meaningful.length > 0 ? meaningful : tokens;

  const unique = [...new Set(primary.map((token) => token.toLowerCase()))].slice(0, 32);
  const quoted = unique.map(quoteForFts).filter((token) => token !== '""');
  if (quoted.length === 0) return [];

  const queries = [quoted.join(" AND ")];
  if (quoted.length > 1) {
    queries.push(quoted.join(" OR "));
    const prefixes = [...new Set(tokens.map((token) => token.toLowerCase()))]
      .map((token) => token.replace(/[^\p{L}\p{N}_]+/gu, ""))
      .filter((token) => token.length > 1)
      .map((token) => `${token}*`);
    if (prefixes.length > 0) queries.push(prefixes.join(" OR "));
  }
  return [...new Set(queries)];
}
