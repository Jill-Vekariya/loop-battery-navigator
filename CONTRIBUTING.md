# Contributing

Discuss substantial scope changes before implementation. Keep contributions focused on a clearly described behavior and use fictional data in issues, tests and screenshots. The repository is currently **UNLICENSED**; no open-source contribution or redistribution license should be assumed.

## Development

Use Node.js 22 or newer:

```sh
npm ci
npm run verify
npm run dev
```

Keep deterministic assessment logic in `public/engine.js` and presentation/browser behavior in `public/app.js`. Preserve relative asset paths so the site works under a GitHub Pages project subpath. Avoid dependencies unless a concrete need justifies them.

## Pull requests

Explain the problem, resulting behavior and verification performed. Include a focused regression check for changes to routing, validation or calculations. Identify checks that could not be completed. Never describe simulated or manually entered evidence as a verified measurement.

Preserve safety-hold precedence, unknown values and separate energy/power checks. Do not add a universal capacity threshold or imply that a photograph determines battery safety. Changes to actual operational acceptance criteria would require qualified engineering review and validated procedures beyond this demo.

Update the relevant documentation when behavior changes. Do not add an open-source license, production certification claim, real third-party credentials or an affiliation with an existing company without explicit authorization.
