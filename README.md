# ANTI HUMAN PROJECT

Cloudflare Pages Functions + D1 + R2 image archive starter.

## Cloudflare resources required
- Cloudflare Pages project: `anti-human-project`
- D1 database: `anti-human-db`
- R2 bucket: `anti-human-images`
- Worker secrets: `ADMIN_CODE` and `SESSION_SECRET` (use long random values)

## Setup
1. Create the D1 database and execute `schema.sql` in its console.
2. Create the R2 bucket `anti-human-images`.
3. Replace `REPLACE_WITH_D1_DATABASE_ID` in `wrangler.toml` with the database ID.
4. Configure the Pages project bindings for D1 (`DB`) and R2 (`IMAGES`) using the same resources.
5. Add `ADMIN_CODE` and `SESSION_SECRET` as Pages Functions secrets.
6. Deploy the contents using `npx wrangler pages deploy public --project-name anti-human-project`. Ensure the `functions/` directory is included in the deployment context; for a local Wrangler Pages deployment, run from this project root.

## Current starter scope
The starter includes the public archive, image search, shareable image URLs, zoom, likes, visit counter, admin login, bulk upload, and image deletion. It does not yet include metadata editing or full collection-management controls. Browser device IDs only approximate one-like-per-device; visitors can reset browser storage or use another device.

This has not been deployed to your Cloudflare account or tested against your account resources. Do not upload private material until the bindings and access code have been configured and verified.
