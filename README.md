# PATH Board

An unofficial, mobile-first departure board for PATH trains.

| Departure board | Station picker |
| --- | --- |
| <img width="300" alt="Departures at Hoboken and Newport with service alerts" src="docs/departure-board.jpg"> | <img width="300" alt="PATH system map and station selection" src="docs/station-picker.jpg"> |

<details>
<summary>Development</summary>

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The server restarts when you edit files in `src/`, `scripts/build.mjs`, or `scripts/dev.mjs`. Refresh the browser to see your changes.

```sh
npm test
npm run lint
npm run build
```

The build produces static files in `dist/client` and a Worker in `dist/server/index.js`.

Regenerate both README screenshots and run the browser spot checks:

```sh
npx playwright-core install chromium
npm run screenshots
npm run test:browser
```

The script uses the built app, a 390 × 763 viewport, and the saved PATH departures and alerts from December 14, 2026 in `scripts/screenshot-data.json`. Set `CHROMIUM_PATH` to use an existing Chromium executable.

</details>

<details>
<summary>Deployment</summary>

For GitHub Pages, run `npm run deploy:github-pages`. This builds the current working directory, including uncommitted edits, and pushes the static site to the `gh-pages` branch on `origin`. It leaves your checkout and staged changes alone. In the repository’s Pages settings, select the root of `gh-pages` as the publishing source.

- Other static hosts: publish `dist/client`.
- Vercel: import the repository.
- ChatGPT Sites: deploy the Worker build.

Set `PATH_PROXY` at build time to choose how the app fetches PATH data:

| Value | Behavior |
| --- | --- |
| `auto` (default) | Same-origin proxy on supported hosts, cors.dev elsewhere |
| `same-origin` | Use a same-origin proxy with the allowlisted PATH URLs |
| `cors.dev` | Use the public CORS relay |
| `direct` | Fetch PATH URLs directly (requires upstream CORS) |
| `custom` | Set `PATH_PROXY_TEMPLATE` to an HTTPS URL containing `{url}` |

`{url}` is replaced with the encoded upstream URL. Build-time proxy configuration is public; do not include secrets.

cors.dev compatibility with all PATH feeds has not yet been confirmed.

</details>

<details>
<summary>Tooling philosophy</summary>

Adopt tools for the value they provide today. Consider what would retain its value and what would need to change if we stopped using them. Prefer improvements that outlast the tool, and keep tool-specific dependencies easy to replace.

</details>

## License

I am happy to attach a license for this project. Please file an issue so I can understand what license would be most useful for the community.
