# johnrichardbryant.com

Personal website, hosted on AWS (Amazon S3, Amazon CloudFront, Amazon Route 53).

## How it works

- Page copy lives in `content/*.yaml`. Templates in `templates/` render it. Don't hardcode copy in HTML.
- `npm run build` renders the site into `dist/`. The build fails on any `{{TODO` placeholder or missing badge image.
- `npm run guardrails` scans content and output for terms that must not appear on the public site.
- CSS is in `src/css/`, JavaScript in `src/js/`. There are no inline scripts or styles.
- Pushes to `main` build and deploy through `.github/workflows/deploy.yml`.

## Local preview

```
npm ci
npm run build
cd dist && python3 -m http.server 8080 --bind 127.0.0.1
```

Then open http://127.0.0.1:8080.
