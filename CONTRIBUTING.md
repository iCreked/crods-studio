# Contributing to CRODS STUDIO

Thank you for your interest in contributing to **CRODS STUDIO**. Please follow the guidelines below to keep changes focused, maintainable, and easy to review.

## Code of Conduct

All contributors are expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Reporting Issues

Before opening a new issue, check existing issues to avoid duplicates. When filing a bug report, please include:

- **Summary:** Concise description of the problem.
- **Steps to reproduce:** Exact actions needed to trigger the behavior.
- **Expected vs. actual behavior:** What should happen and what happened instead.
- **Environment:** OS version, Node.js version (`node -v`), browser (Chrome/Edge), and whether FFmpeg is installed.
- **Logs / screenshots:** Relevant terminal output or `data/server.log` snippets (redact any API keys or private paths before posting).

For feature requests, describe the concrete production workflow the change improves and note whether it affects the canvas graph, backend renderer, or API provider layer.

## Pull Requests

1. **Fork and branch:** Create a short-lived branch from `main` (e.g., `fix/canvas-wheel-guard` or `feat/node-export`).
2. **Keep changes scoped:** Submit one logical change per PR. Avoid unrelated refactors or formatting churn.
3. **Respect local-first defaults:**
   - Never commit `.env`, `data/`, generated media (`*.mp4`, `*.mp3`, `*.wav`), or hardcoded API keys.
   - Do not add telemetry, external analytics, or unrequested cloud dependencies.
4. **Update localization when changing UI copy:** Add corresponding entries for both `en` and `ru` in `src/i18n.ts`.
5. **Verify before opening the PR:**

```bat
npm run lint
npm run build
```

6. **PR description:** Briefly explain what changed, why it is needed, and how you tested it. Attach a screenshot or short recording for UI changes.

## License

By contributing to this repository, you agree that your contributions will be licensed under the [MIT License](LICENSE).
