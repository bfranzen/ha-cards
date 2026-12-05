# Contributing to HA Cards

Contributions, bug fixes, and new card proposals are welcome!

## Local Development

```bash
npm install
npm run dev      # opens Vite dev server; preview at http://localhost:5173/demo/index.html
npm run typecheck
npm test
npm run build    # outputs dist/ha-cards.js
```

## Architecture

- `src/index.ts` — registers all cards into `customElements` and `window.customCards`.
- `src/shared/` — shared Home Assistant TypeScript types and registration helpers.
- `src/cards/<card-name>/` — self-contained card implementation, visual GUI editor, discovery/helpers, and Vitest tests.

## Guidelines

- Use standard Home Assistant CSS custom properties (`--ha-card-background`, `--primary-color`, `--primary-text-color`, `--secondary-text-color`, `--divider-color`, etc.) so cards look native in both light and dark themes.
- Avoid flooding Home Assistant / hardware integrations during drag gestures (commit on release by default or throttle).
- Guard destructive actions (such as resetting calibrations) with confirmation.
- Keep `dist/` out of git commits — GitHub Actions builds and attaches `ha-cards.js` automatically on version tags (`v*`).
