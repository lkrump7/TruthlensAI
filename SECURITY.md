# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem. Report it privately
through GitHub's [private vulnerability reporting][advisory] on this repository
(Security → Report a vulnerability). If you cannot use that channel, contact the
maintainer through their GitHub profile.

[advisory]: https://github.com/lkrump7/TruthlensAI/security/advisories/new

Include what you can: the affected route or module, a reproduction, and the
impact you believe it has. You will get an acknowledgement, and credit in the
fix once it ships if you want it.

## What is in scope

- Authentication and session handling (`lib/auth*.mjs`, `middleware.js`).
- Server-side fetching of untrusted URLs, including SSRF and redirect handling.
- Upload handling: PDF, DOCX, image, audio, and video parsing, size caps, and
  temp-file cleanup.
- Prompt injection that survives the screen and changes a verdict.
- Secrets exposure: keys, tokens, or user data in logs, responses, or errors.

## What is not in scope

- The accuracy of a verdict on a given claim. Wrong verdicts with correct
  citations are a quality bug — open a normal issue with the claim, the cited
  passages, and the mode (`live` or `demo`).
- Rate limiting or abuse protections on a self-hosted instance you run yourself.
- Findings that require a compromised host, browser extension, or physical access.

## Handling of secrets

TruthLens runs with or without model keys. Without a key it says so on screen
and marks demo verdicts as demo. It never presents a demo verdict as live, and
it never falls back to canned evidence in live mode. Keep it that way: a change
that hides a missing key or a failed fetch is a security-relevant regression.
