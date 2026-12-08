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

The intended repository is `Jill-Vekariya/loop-battery-navigator`. Its expected project-site address is `https://jill-vekariya.github.io/loop-battery-navigator/`. Treat that address as a deployment target until the workflow and page have been checked successfully.

1. Push the reviewed source and lockfile to the repository.
2. In repository **Settings → Pages**, choose **GitHub Actions** as the source.
3. Confirm that checks run for pushes to `main` and pull requests. A pull request must not publish a site.
4. Allow the Pages job to publish the static `public/` directory only after verification succeeds on `main`.
5. Review the workflow run and its deployment URL. Open that URL and confirm that styles, scripts and the master prompt load from the repository subpath.

The workflow uses GitHub’s supplied token and Pages permissions; it requires no custom application secrets. Use the repository’s reviewed workflow definitions and GitHub’s [official custom-workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) for current platform requirements.

## Release checklist

Check all five scenario routes, missing-field behavior, browser saving/reopening and a representative JSON import. Confirm the public-demonstration labeling and absence of sensitive material. Review the known download-test limitation in [VALIDATION.md](VALIDATION.md); verify a real downloaded file before claiming download coverage.

Pages serves a public static site. It does not add authentication, a private database or production engineering controls. Publishing it does not change those limitations.

To roll back a defective release, revert the relevant change on `main`, rerun verification and allow the reviewed prior state to redeploy. Keep the deployment run and commit together when documenting a release.
