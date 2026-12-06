# Compose deployment

Build from a clean checkout matching the running release, with no untracked or ignored files in `server/`. The server image includes the server and database migrations; secrets and data stay outside the image and repository. The base Compose file runs both services as UID and GID 1000; the rootless override described below uses container UID and GID 0. The app starts with umask 0077. The tunnel uses a separate private configuration and read-only credentials.

Set the following variables in a private Compose environment file outside the checkout: `NEXUS_ENV_FILE` (the existing server environment file), `NEXUS_DATA_PATH`, `NEXUS_BACKUP_PATH`, `NEXUS_PUBLIC_HOST`, `NEXUS_MCP_HOST`, `NEXUS_RELEASE`, `NEXUS_BIND_PORT`, `NEXUS_TUNNEL_CONFIG`, and `NEXUS_TUNNEL_CREDENTIALS`. The tunnel configuration must refer to `/config/credentials.json` and route the public hostname and, when set, the connector hostname to `http://nexus:<container-port>`. Keep the original tunnel configuration for systemd rollback. For an isolated test, set the required `NEXUS_BIND_PORT` to a different port; do not start a second server against the production data or backup directory. Set `NEXUS_CONTAINER_PORT` to override the container port, and leave `NEXUS_MCP_HOST` empty to disable the connector. Build a fresh image for each release tag before starting it. Compose and systemd parse environment files differently; check that every value is interpreted identically without printing secrets, and use a separate private Compose-compatible file if needed. Follow the server guide restore rehearsal before a new release. Keep all configuration files private.

Give each stack a distinct project name and use it consistently in every Compose command. Build and test against a restored copy of the data and a separate backup directory, without the tunnel profile. Ensure the data and backup directories already exist and are writable by the selected container user. While the original units are still running, build the matching release image explicitly with `docker compose --env-file <private-compose-env> -p <project> -f deploy/seoul/compose.yaml build nexus` and test it on the isolated copy; then stop and disable the original server and tunnel units and start production with `--profile tunnel up -d --no-build`. Check the service health, local HTTP response, public access, and scheduled backup settings. The environment file's backup time is preserved and the backup directory is mounted at `/backups`.

If the switch fails, use the same project name used at startup to stop the Compose project; verify that no server container remains before restarting the original units:

```sh
docker compose --env-file <private-compose-env> -p <project> -f deploy/seoul/compose.yaml --profile tunnel down
systemctl --user enable --now <server-unit> <tunnel-unit>
```

Restore a backup only when needed: stop whichever app instance is running, verify the checksum, and copy the saved data into the original data directory with its private permissions. Restart only one instance. A backup restores the state at its creation time and therefore discards later writes.

## Rootless Docker

Use `docker context show` to confirm the intended rootless engine; ensure `DOCKER_HOST` and `DOCKER_CONTEXT` do not override it. Rootless Docker maps container UID 0 to the daemon user's host UID, while container UID 1000 maps to a subordinate host UID (typically 100999 for a subordinate range starting at 100000). Apply the rootless override when the data, backup, tunnel configuration and credentials are owned or readable by the daemon user. Container root here has root privileges inside its user namespace, not host root; it can still access files available to the daemon user. Keep the credentials read-only and private. Do not apply this override to a rootful daemon: its UID 0 would be host root.

Use the same project name, environment file and both Compose files in every command. Build and test on isolated data as above, then start the intended stack using:

```sh
docker compose --env-file <private-compose-env> -p <project> -f deploy/seoul/compose.yaml -f deploy/seoul/compose.rootless.yaml --profile tunnel up -d --no-build
```

For a rootless rollback or shutdown use the same arguments with `down`, without `-v`, before starting another instance. Check the rootless cgroup CPU controller and apply a separately reviewed override if CPU limits cannot be delegated.
