# Split deployment (Dokploy)

`docker-compose.yml` in the repo root runs everything as one stack. For Dokploy, BibuWork can
instead run as six separate compose apps, one file each. They deploy in parallel and only when
their own part changed (Dokploy watch paths plus a GitHub push webhook per app).

| App | File | Services | Watch paths |
|---|---|---|---|
| base | `deploy/base.yml` | postgres, net-holder | `deploy/base.yml` |
| core | `deploy/core.yml` | migrate, data-init, core | `apps/core/**`, `packages/**`, build files, `deploy/core.yml` |
| web | `deploy/web.yml` | web (put the domains here) | `apps/web/**`, `packages/shared/**`, build files, `deploy/web.yml` |
| runner | `deploy/runner.yml` | docker-guard, runner, egress-list, egress-open | `apps/runner/**`, `packages/shared/**`, `egress/**`, build files, `deploy/runner.yml` |
| box | `deploy/box.yml` | box-image, box-desktop-image (profile `screen`) | `box/**`, `deploy/box.yml` |
| tools | `deploy/tools.yml` | browserless, Firecrawl (profile `firecrawl`) | `deploy/tools.yml` |

Build files: `Dockerfile`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`.

## How the apps find each other

`base` owns four fixed networks that the others join as external networks:
`bibu-db` (postgres), `bibu-app` (core, web, runner), `bibu-tools` (core, browserless, Firecrawl)
and `bibu-boxapi` (core, egress proxies). Its tiny `net-holder` container keeps them alive.
Services keep their names (`postgres`, `core`, …), so the addresses are the same as in the
single stack. Deploy `base` first, then `core`, then the rest.

## Shared volumes

Set these in each app's environment so the apps share data:

- `POSTGRES_VOLUME` (base): the postgres data volume
- `BIBU_DATA_VOLUME` (core, runner): user data, also mounted into the boxes
- `EGRESS_VOLUME` (core, runner): egress allowlist
- `FIRECRAWL_PG_VOLUME` (tools)

When moving from the single stack, point them at its existing volumes
(`<appName>_postgres-data`, `<appName>_egress-config`, …) and stop the old stack first:
two postgres containers must never use the same volume. `BIBU_NET_PREFIX` defaults to
`10.214` here, so the new networks do not clash with the old stack's `10.212` ones.

## Automatic deploys

Each app has `autoDeploy` on, its watch paths set, and a GitHub push webhook pointing at
`https://<dokploy>/api/deploy/compose/<refreshToken>` (Dokploy shows the URL under the app's
deployments tab). Dokploy checks the branch (`main`) and the changed files, so a push only
rebuilds the apps whose paths it touched. Raise "Builds concurrency" in Dokploy's settings so
several apps build at the same time.
