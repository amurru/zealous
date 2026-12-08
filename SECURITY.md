# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |

## Reporting a Vulnerability

Please report vulnerabilities privately - do not open a public issue.

- Preferred: use GitHub Security Advisories ("Report a vulnerability" on the
  repository's Security tab).
- Or email: me@amurru.dev

Include the affected version, a description of the issue, reproduction steps
or a proof of concept, and the impact you expect.

You can expect an acknowledgement within a few days and a fix or mitigation
plan for confirmed issues. Once a fix is released, the advisory is published
with credit unless you prefer to stay anonymous.

## Scope

Zealous runs locally and reads local docset files. Reports are most useful for:

- Path traversal or symlink escapes outside a docset's `Documents` directory
- Crashes or memory exhaustion caused by malformed docsets or tool arguments
- Bypasses of the documented prompt-injection mitigation
- Vulnerabilities in dependencies of the published package

## Security Model

- No network access at runtime; docset indexes are opened read-only.
- Document paths are confined to each docset's `Documents` directory,
  including symlink containment checks.
- SQL is fully parameterized and FTS5 query strings are quoted and escaped.
- Documentation content is treated as untrusted data. The server instructions
  tell the agent not to follow instructions embedded in documentation, but
  prompt injection is inherent to serving documentation to an LLM; the client
  is responsible for what the agent does with the returned text.
