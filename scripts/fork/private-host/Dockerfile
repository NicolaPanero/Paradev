FROM rust:bookworm AS transfer
RUN apt-get update && apt-get install -y --no-install-recommends clang cmake libclang-dev perl protobuf-compiler
WORKDIR /src
COPY scripts/fork/txcript-version.json /tmp/version.json
RUN tag=$(sed -n 's/.*"tag": "\([^"]*\)".*/\1/p' /tmp/version.json) && test -n "$tag" && git init && git fetch --depth 1 https://github.com/NicolaPanero/txcript.git "refs/tags/$tag" && git checkout --detach FETCH_HEAD && cargo build --release --locked -p txcript-cli && cargo build --release --locked -p txcript --example superset-transfer --no-default-features --features opencode,codex_zstd && target/release/txcript --version | grep -Fx "txcript ${tag#v}" && target/release/examples/superset-transfer capabilities

FROM oven/bun:1.4.3 AS manifests
RUN --mount=type=bind,source=.,target=/repo cd /repo && mkdir /manifests && find . -name package.json -exec cp --parents {} /manifests/ \;

FROM oven/bun:1.4.3 AS host
WORKDIR /src
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl g++ git make python3 xz-utils && curl -fsSLo /tmp/node.tar.xz https://nodejs.org/dist/v22.23.4/node-v22.23.4-linux-arm64.tar.xz && tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1
COPY --from=manifests /manifests/ ./
COPY bun.lock bunfig.toml ./
COPY patches/ patches/
RUN test "$(uname -m)" = aarch64 && bun install --frozen-lockfile --ignore-scripts && cd "$(dirname "$(find node_modules/.bun -path '*/node_modules/node-pty/package.json' -print -quit)")" && npx --yes node-gyp rebuild
COPY . .
RUN cd packages/cli && ln -sf ../@superset/cli-framework/src/bin.ts node_modules/.bin/cli-framework && SUPERSET_WEB_URL=http://127.0.0.1:1 SUPERSET_API_URL=http://127.0.0.1:1 RELAY_URL=http://127.0.0.1:1 bun run build:dist --target=linux-arm64
WORKDIR /src/packages/cli/dist/superset-linux-arm64
COPY --from=transfer /src/target/release/txcript bin/txcript-cli
COPY --from=transfer /src/target/release/examples/superset-transfer bin/txcript-transfer
COPY --from=transfer /src/LICENSE share/txcript-LICENSE
COPY scripts/fork/private-host/runtime share/private-host
RUN cp share/private-host/paradev-private-host bin/ && mkdir /out && tar -czf /out/paradev-private-host-linux-arm64.tar.gz . && cd /out && sha256sum *.tar.gz > SHA256SUMS
FROM scratch AS artifacts
COPY --from=host /out/ /
