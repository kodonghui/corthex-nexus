# Compose 배포

실행 중인 릴리스와 일치하고 `server/`에 추적하지 않거나 무시된 파일이 없는 깨끗한 체크아웃에서 이미지를 빌드합니다. 서버 이미지에는 서버와 데이터베이스 마이그레이션만 포함하며 비밀값과 데이터는 이미지와 저장소 밖에 둡니다. 기본 Compose 파일은 두 서비스를 UID와 GID 1000으로 실행하고, 아래 rootless override는 컨테이너 UID와 GID 0을 사용합니다. 앱은 umask 0077로 시작합니다. 터널은 별도의 비공개 설정과 읽기 전용 자격 증명을 사용합니다.

체크아웃 밖의 비공개 Compose 환경 파일에 `NEXUS_ENV_FILE`(기존 서버 환경 파일), `NEXUS_DATA_PATH`, `NEXUS_BACKUP_PATH`, `NEXUS_PUBLIC_HOST`, `NEXUS_MCP_HOST`, `NEXUS_RELEASE`, `NEXUS_BIND_PORT`, `NEXUS_TUNNEL_CONFIG`, `NEXUS_TUNNEL_CREDENTIALS`를 설정합니다. 터널 설정은 `/config/credentials.json`을 참조하고 공개 호스트와 설정된 경우 커넥터 호스트를 `http://nexus:<container-port>`로 연결해야 합니다. systemd 롤백을 위해 원래 터널 설정을 보존합니다. 격리 테스트에는 필수 항목인 `NEXUS_BIND_PORT`를 운영과 다른 포트로 설정하고 운영 데이터나 백업 디렉터리에 두 번째 서버를 시작하지 않습니다. 컨테이너 포트를 바꾸려면 `NEXUS_CONTAINER_PORT`를 설정하고 커넥터를 비활성화하려면 `NEXUS_MCP_HOST`를 비워 둡니다. 각 릴리스 태그에 대해 시작하기 전에 새 이미지를 빌드합니다. Compose와 systemd는 환경 파일을 다르게 해석하므로 비밀값을 출력하지 않고 모든 값의 해석이 같은지 확인하고 필요하면 별도의 비공개 Compose 호환 파일을 사용합니다. 새 릴리스 전에는 서버 안내서의 복원 리허설을 따릅니다. 설정 파일은 모두 비공개로 유지합니다.

스택마다 구별되는 프로젝트 이름을 정하고 모든 Compose 명령에 일관되게 사용합니다. 터널 프로필 없이 복원한 데이터 사본과 별도 백업 디렉터리에서 빌드하고 테스트합니다. 데이터와 백업 디렉터리가 이미 있고 선택한 컨테이너 사용자가 쓸 수 있는지 확인합니다. 기존 유닛이 실행되는 동안 일치하는 릴리스 이미지를 `docker compose --env-file <private-compose-env> -p <project> -f deploy/seoul/compose.yaml build nexus`로 명시적으로 빌드하고 격리된 사본으로 테스트한 뒤 기존 서버와 터널 유닛을 중지하고 비활성화합니다. 운영에서는 `--profile tunnel up -d --no-build`로 시작합니다. 서비스 상태, 로컬 HTTP 응답, 공개 접속과 예약 백업 설정을 확인합니다. 환경 파일의 백업 시간은 유지하고 백업 디렉터리는 `/backups`에 마운트합니다.

전환에 실패하면 시작할 때 사용한 것과 같은 프로젝트 이름으로 Compose 프로젝트를 중지하고 서버 컨테이너가 남지 않았는지 확인한 뒤 원래 유닛을 시작합니다.

```sh
docker compose --env-file <private-compose-env> -p <project> -f deploy/seoul/compose.yaml --profile tunnel down
systemctl --user enable --now <server-unit> <tunnel-unit>
```

백업 복원은 필요한 경우에만 합니다. 실행 중인 앱을 중지하고 체크섬을 확인한 뒤 저장한 데이터를 원래 데이터 디렉터리에 비공개 권한으로 복사합니다. 인스턴스는 하나만 다시 시작합니다. 백업은 생성 당시 상태로 복원하므로 이후 기록은 사라집니다.

## Rootless Docker

`docker context show`로 사용할 rootless 엔진을 확인하고 `DOCKER_HOST`와 `DOCKER_CONTEXT`가 이를 덮어쓰지 않게 합니다. Rootless Docker의 컨테이너 UID 0은 데몬 사용자의 호스트 UID로, 컨테이너 UID 1000은 보조 호스트 UID(보조 범위가 100000에서 시작하면 보통 100999)로 매핑됩니다. 데이터·백업·터널 설정과 자격 증명을 데몬 사용자가 소유하거나 읽을 수 있는 경우 rootless override를 적용합니다. 여기서 컨테이너 root는 사용자 네임스페이스 안의 root 권한을 가지며 호스트 root는 아니지만 데몬 사용자가 접근할 수 있는 파일에 접근할 수 있습니다. 자격 증명은 읽기 전용과 비공개로 유지합니다. rootful 데몬에 이 override를 적용하면 UID 0이 호스트 root이므로 적용하지 않습니다.

모든 명령에 같은 프로젝트 이름, 환경 파일과 두 Compose 파일을 사용합니다. 위와 같이 격리된 데이터에서 빌드와 시험을 마친 뒤 원하는 스택을 시작합니다.

```sh
docker compose --env-file <private-compose-env> -p <project> -f deploy/seoul/compose.yaml -f deploy/seoul/compose.rootless.yaml --profile tunnel up -d --no-build
```

rootless 롤백이나 중지 시에도 같은 인수로 `down`을 실행하고 `-v`는 사용하지 않은 뒤 다른 인스턴스를 시작합니다. rootless cgroup CPU 컨트롤러를 확인하고 CPU 제한 위임이 안 되면 별도 검토한 override를 적용합니다.
