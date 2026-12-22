# Security Policy

## Local-First Security Model

CRODS STUDIO is designed to run strictly as a local application on the user's workstation. It does not include telemetry, remote account systems, or third-party CRODS backend servers.

- **Credential Storage:** API keys are stored exclusively on your local machine—either in `.env` (loaded only by `server.ts`) or inside the user-editable provider settings persisted to `data/studio_state.json`. Both `.env` (and `.env.*`) and `data/` are excluded via `.gitignore`.
- **Server-Side Proxying:** All outbound requests to LLM, model catalog, and TTS endpoints are executed exclusively through the local Express server (`server.ts`). Secret keys configured in `.env` are never returned by `GET /api/config` or exposed to browser code.
- **Endpoint Validation:** Outbound provider URLs are validated on the server to enforce `http://` or `https://` schemes and block cloud metadata hosts (such as `169.254.169.254`).
- **Local Workspace & Media Isolation:** Rendered videos, synthesized audio, uploaded media, and workspace files remain inside your local `data/` directory or the workspace folder you explicitly select.
- **External Links:** Links in the UI (such as provider registration links) open in a new tab with `rel="noopener noreferrer"`.

## Safe Usage Recommendations

- Never commit `.env`, `data/`, or screenshots containing visible API keys to a public repository.
- Run the studio bound to localhost; do not expose port `3005` directly to the public internet without adding authentication and TLS termination.
- Review any third-party HTML/JS scene code before granting external network access outside the sandboxed preview.

## Supported Versions

| Version | Supported |
| :--- | :---: |
| `1.0.x` | Yes |

## Reporting a Vulnerability

If you discover a security issue in CRODS STUDIO:

1. **Do not** disclose exploit details or credentials in a public GitHub issue.
2. Open a private **Security Advisory** in the repository's **Security** tab on GitHub (preferred) describing:
   - The affected component or endpoint.
   - Steps to reproduce or a minimal proof of concept.
   - Potential impact and suggested remediation, if known.

Reports are reviewed as promptly as possible, and verified issues will be patched in the next release with credit to the reporter unless anonymity is requested.
