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

Open [localhost:3000](http://localhost:3000). The server restarts when you edit files in `src/`, `build.mjs`, or `dev.mjs`. Refresh the browser to see your changes.

```sh
npm test
npm run lint
npm run build
```

The build produces a self-contained Worker in `dist/server/index.js`.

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

ChatGPT Sites: deploy the Worker build.

</details>

<details>
<summary>Tooling philosophy</summary>

Adopt tools for the value they provide today. Consider what would retain its value and what would need to change if we stopped using them. Prefer improvements that outlast the tool, and keep tool-specific dependencies easy to replace.

</details>

## License

I am happy to attach a license for this project. Please file an issue so I can understand what license would be most useful for the community.
