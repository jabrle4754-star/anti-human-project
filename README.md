# ANTI HUMAN PROJECT

An independent visual archive built with Cloudflare Pages Functions, D1, and GetPronto-managed image storage.

## Repository layout

- `public/` — static website assets (`index.html`, `app.js`, `style.css`)
- `functions/api/[[path]].js` — Pages Functions API routes
- `schema.sql` — D1 schema
- `wrangler.toml` — Pages output directory and D1 binding configuration

## Cloudflare resources and bindings

- Pages project: `anti-human-project`
- Production branch: `main`
- Static output directory: `./public`
- D1 database: `anti-human-db`
- D1 binding name: `DB`
- Runtime secrets: `ADMIN_CODE` and `GETPRONTO_API_KEY`

The D1 binding must be configured for the production environment (and Preview too, if previews are used). The existing database must be retained; apply `schema.sql` only if its tables have not already been created. Do not drop or recreate the database.

GetPronto is the configured external image-storage provider. The upload integration in the Pages Function expects the API responses implemented in `functions/api/[[path]].js`; verify those endpoints and response fields against the current GetPronto API documentation before relying on uploads or deletion in production.

## Deployment configuration

The repository contains no `package.json` and no GitHub Actions deployment workflow. It does not require a frontend build step: the static files are already in `public/`.

Cloudflare deployment settings are stored in the Cloudflare dashboard, not in this repository's Wrangler file. Keep one deployment mechanism only:

- For a Cloudflare Pages Git integration project, connect this repository and the `main` branch, leave the build command empty, and set the output directory to `public`. Pages Git integration deploys commits automatically.
- If this repository is instead being run through **Workers Builds**, its Build and Deploy commands and selected build API token are configured under the Worker’s **Settings → Build**. Do not assume those settings are controlled by `wrangler.toml`.

The command `npx wrangler pages deploy ./public --project-name=anti-human-project` is a direct Pages deployment command. It calls the Cloudflare Pages API and therefore requires a valid user API token with **Account → Cloudflare Pages → Edit** access to the account containing the Pages project. If used from Workers Builds, ensure the command's `CLOUDFLARE_API_TOKEN` build secret is the intended token; that environment variable takes precedence for Wrangler authentication. Never commit token values or put them in browser code.

## Current application scope

The current application includes:

- Public image archive, search by image name/number/description, and collection filtering
- Image viewer, previous/next navigation, zoom, and shareable image URLs
- Likes and a visit counter
- Admin login, multi-file upload, and image deletion

The current admin interface does **not** yet implement image metadata editing, hide/unhide, collection creation/editing, or manual sorting. The language toggle currently translates only the top navigation labels; it is not a complete Arabic translation. Browser-generated device IDs provide a best-effort one-like-per-device limit, not a tamper-proof identity.

Before uploading private material, verify the Cloudflare D1 binding, runtime secrets, admin authentication, and GetPronto API contract in the live environment.
