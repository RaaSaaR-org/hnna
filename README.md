# HNNA demonstrator site

Vite multi-page site (vanilla TypeScript, three.js). Architecture, page contract, design system and the 3D module are described in [ARCHITECTURE.md](ARCHITECTURE.md). The project overview is in [../README.md](../README.md).

```
npm install
npm run dev       # http://localhost:5180
npm run build     # tsc --noEmit && vite build -> dist/
npm run preview   # serve dist/ on :4173 (no cache headers, no compression: not a host simulation)
```

## Deploying

**Production (hnna.emai.dev):** push to `main`. The GitHub Action [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) builds with `VITE_SITE_URL=https://hnna.emai.dev` and publishes `dist/` to the `gh-pages` branch (with `CNAME` and `.nojekyll`), which GitHub Pages serves. A rebuild without a code change: *Actions → Deploy to GitHub Pages → Run workflow*. The notes below are for building and hosting it anywhere else.

`dist/` is a plain static site with relative URLs, so it runs at a domain root or under a sub-path.

**1. Build with the public URL.** Canonical, `og:url`, `og:image`, hreflang, `sitemap.xml` and `robots.txt` need the absolute address, including any sub-path:

```
VITE_SITE_URL=https://hnna.emai.dev npm run build        # domain root
VITE_SITE_URL=https://emai.dev/hnna npm run build        # sub-path
```

The sub-path matters for the 404 page too: `404.html` is served for any missing path, so its CSS, JS, fonts and links are root-absolute URLs built from the path of `VITE_SITE_URL` (`/` or `/hnna/`). Built without the sub-path, the 404 page loads unstyled under `/hnna/`.

**2. Host requirements.**
- **404 mapping:** serve `404.html` with status 404 for missing paths. Cloudflare Pages and Netlify do this automatically. nginx: `error_page 404 /404.html;` (or `/hnna/404.html` under a sub-path). Apache: `ErrorDocument 404 /hnna/404.html`.
- **Trailing slash:** pages are `…/index.html` files with relative URLs, so `/use-cases/thyssenkrupp-sheet-metal` (no slash) must redirect to `/use-cases/thyssenkrupp-sheet-metal/`. Without the slash, `../../` resolves one level too high and CSS, JS and media break under a sub-path. nginx, Apache, S3 website hosting, Cloudflare Pages, Netlify and GitHub Pages redirect by default. On Vercel, set `"trailingSlash": true`. Do not enable a "strip trailing slash" or "clean URLs without slash" option.

**3. Caching and headers.** `public/_headers` (copied to `dist/_headers`) sets them on Cloudflare Pages and Netlify:
- `/assets/*` (hashed Vite output): `public, max-age=31536000, immutable`
- `models/`, `media/`, `data/`, `fonts/`, `og/`, `brand/` (not hashed): one week. When one of these files changes, rename it or add `?v=2` where it is referenced.
- HTML pages: `no-cache` (always revalidated)
- `Content-Type` for `.glb` (`model/gltf-binary`), `.mp4` (`video/mp4`) and `licenses/*` (`text/plain; charset=utf-8`, so the notices open in the browser instead of downloading)
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`

On any other host, configure the same rules in the server.

**4. Compression and byte ranges** (not set by `_headers`, check them on every host):

```
# Brotli or gzip for text/html, text/css, application/javascript, application/json, image/svg+xml,
# application/xml AND model/gltf-binary. Many hosts skip .glb by default. Measured: three.js chunk
# 1076 KB -> 243 KB (br), g1-dex3-hd.glb 1764 KB -> 1172 KB (br), episode JSON 452 KB -> 81 KB.
# mp4, jpg and woff2 are already compressed: leave them alone.
# nginx:
#   gzip on;
#   gzip_types text/css application/javascript application/json image/svg+xml application/xml model/gltf-binary;
#   types { model/gltf-binary glb; }   # if mime.types lacks it

# Byte-range requests (Accept-Ranges: bytes, 206 Partial Content) must stay on for video: Safari and iOS
# do not play an mp4 without them. Cloudflare Pages, Netlify, nginx and Apache support them by default;
# a proxy or function in front of the files must pass the Range header through.

# Verify after deploying:
curl -sI -H 'Accept-Encoding: br, gzip' https://<host>/models/g1-dex3-hd.glb   # content-encoding, content-type, cache-control
curl -sI -H 'Range: bytes=0-1' https://<host>/media/home/twin-station.mp4      # 206 + content-range
curl -sI https://<host>/use-cases/thyssenkrupp-sheet-metal                     # 301/308 to the trailing slash
curl -sI https://<host>/does-not-exist                                          # 404 with the branded page
```

**5. After deploying:** run each page through the LinkedIn Post Inspector to refresh its preview, and re-run the QA scripts in `../qa/` against the live URL.

## Build notes

- HTML comments are kept in the source and removed from the built pages (`stripHtmlComments` in `vite.config.ts`). `HNNA_KEEP_COMMENTS=1 npm run build` keeps them for debugging.
- Licence and credit notices are in `public/licenses/` and linked from the footer (`src/partials/footer.html`).
