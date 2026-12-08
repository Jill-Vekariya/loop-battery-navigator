# Deployment

## Local verification

Install Node.js 22 or newer. In a clean checkout, run:

```sh
npm ci
npm run verify
npm run dev
```

Visit [http://127.0.0.1:3000](http://127.0.0.1:3000). Serve the site over HTTP instead of opening `index.html` directly: the interface fetches the master prompt as a separate file.

## GitHub Pages

The public repository is [Jill-Vekariya/loop-battery-navigator](https://github.com/Jill-Vekariya/loop-battery-navigator). The deployed application is [https://jill-vekariya.github.io/loop-battery-navigator/](https://jill-vekariya.github.io/loop-battery-navigator/).

The [initial deployment workflow](https://github.com/Jill-Vekariya/loop-battery-navigator/actions/runs/48004194766) completed all three jobs successfully on 2026-12-08. The public application and master prompt were checked in Chrome, including a downloaded JSON report reimported into the application.

1. Push the reviewed source and lockfile to the repository.
2. In repository **Settings → Pages**, choose **GitHub Actions** as the source.
3. Confirm that checks run for pushes to `main` and pull requests. A pull request must not publish a site.
4. Allow the Pages job to publish the static `public/` directory only after verification succeeds on `main`.
5. Review the workflow run and its deployment URL. Open that URL and confirm that styles, scripts and the master prompt load from the repository subpath.

The workflow uses GitHub’s supplied token and Pages permissions; it requires no custom application secrets. Use the repository’s reviewed workflow definitions and GitHub’s [official custom-workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) for current platform requirements.

## Release checklist

Check all five scenario routes, missing-field behavior, browser saving/reopening and a representative JSON import. Confirm the public-demonstration labeling and absence of sensitive material. Use the [validation record](VALIDATION.md) as the baseline, and recheck the affected report/import flow when changing serialization.

Pages serves a public static site. It does not add authentication, a private database or production engineering controls. Publishing it does not change those limitations.

To roll back a defective release, revert the relevant change on `main`, rerun verification and allow the reviewed prior state to redeploy. Keep the deployment run and commit together when documenting a release.
