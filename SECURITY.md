# Security and data handling

## Scope

GitHub Pages serves the public static demo with fictional records. The private pilot runs separately on Node.js 24 and SQLite. It uses authenticated site-scoped accounts, roles, CSRF and origin checks, private evidence, audit history and transaction-bound idempotency. The default service binds to loopback. An authorized deployment must use the documented HTTPS reverse proxy, approved volume and backup encryption, named accounts, and network access controls. The SQLite data directory and backup contain confidential records if real inputs are used.

Do not enter or commit customer identities, private battery histories, patient information, confidential employer documents, passwords, access tokens or proprietary test reports. Review screenshots and sample files before publishing them.

## Browser behavior

JSON imports are parsed in the browser. Image selection creates a temporary local preview; images are not included in saved records or reports. Assessment saves use `localStorage`, which can persist after the tab closes. Browser-profile access or another script running on the same origin may expose that storage.

Use **Clear saved records** to remove demonstration saves. Do not treat browser storage as a secure archive. A public hosting service can receive ordinary page requests; the application’s local-processing design is not a guarantee of private browsing.

The software performs no hardware control, BMS connection or battery testing. The displayed routes are decision examples, not permission to handle, energize or deploy an actual battery.

## Reporting an issue

For a non-sensitive defect, open a GitHub issue with reproduction steps and fictional input. For a potential vulnerability, use GitHub private vulnerability reporting if enabled, or an available private contact for the repository owner. Do not post secrets, exploit material involving private data or real customer records in a public issue. No response-time commitment is established by this document.

Use the [private pilot deployment notes](docs/INDUSTRIAL-PILOT.md) for credentials, the runtime directory and backup restoration. The research environment is offline from the pilot. The structured evidence brief accepts no prompts and invokes no external models. Independent security assessment and deployment testing remain prerequisites for customer records.
