# Security and data handling

## Scope

This repository and its planned demo site are public. The current application has no accounts, application backend, tenant isolation, encrypted record store or controlled approval system. It is intended for fictional and non-sensitive demonstration data.

Do not enter or commit customer identities, private battery histories, patient information, confidential employer documents, passwords, access tokens or proprietary test reports. Review screenshots and sample files before publishing them.

## Browser behavior

JSON imports are parsed in the browser. Image selection creates a temporary local preview; images are not included in saved records or reports. Assessment saves use `localStorage`, which can persist after the tab closes. Browser-profile access or another script running on the same origin may expose that storage.

Use **Clear saved records** to remove demonstration saves. Do not treat browser storage as a secure archive. A public hosting service can receive ordinary page requests; the application’s local-processing design is not a guarantee of private browsing.

The software performs no hardware control, BMS connection or battery testing. The displayed routes are decision examples, not permission to handle, energize or deploy an actual battery.

## Reporting an issue

For a non-sensitive defect, open a GitHub issue with reproduction steps and fictional input. For a potential vulnerability, use GitHub private vulnerability reporting if enabled, or an available private contact for the repository owner. Do not post secrets, exploit material involving private data or real customer records in a public issue. No response-time commitment is established by this document.
