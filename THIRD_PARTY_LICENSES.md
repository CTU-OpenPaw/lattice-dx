<!--
@file LatticeDX — Open Digital Enterprise Platform
@author CTU-OpenPaw
@copyright (C) 2026 CTU-OpenPaw
@license Apache-2.0
@see https://github.com/CTU-OpenPaw/lattice-dx
SPDX-License-Identifier: Apache-2.0
-->
# Third-Party Licenses & Complete Dependency Attribution — LatticeDX `v0.4.3`

Tài liệu này liệt kê đầy đủ **100% toàn bộ 260 thành phần** (gồm **12** gói first-party `Apache-2.0`, **230** thư viện npm trực tiếp & bắc cầu từ `pnpm-lock.yaml` / `plugin-enterprise-auth/package-lock.json`, và **18** container OCI biên ngoài khóa `@sha256:`), được sinh xác định từ [`docs/sbom-cyclonedx.json`](docs/sbom-cyclonedx.json) và siêu dữ liệu `LICENSE` / `package.json` thực tế của từng gói cài đặt.

> **Cam kết Pure-OSI:** 100% kho mã nguồn Git (`https://github.com/CTU-OpenPaw/lattice-dx`) và gói phát hành `latticedx-0.4.3-src.tar.gz` chỉ chứa mã nguồn & thư viện chuẩn OSI (`0` `BSL-1.1`, `0` `ThingsBoard`, `0` `EMQX`, `0` non-OSI workflow engines, `0` `.gitmodules`, `0` `upstream/`). Các container OCI bên ngoài chạy tách biệt qua giao thức mạng chuẩn và giữ nguyên toàn bộ điều khoản giấy phép gốc (bao gồm Điều 5.2 NocoBase).

## 1. Tổng hợp Phân bổ Giấy phép (`260/260` Đã Phân giải)

| Giấy phép (SPDX / Upstream) | Số thành phần | Phạm vi áp dụng | Tham chiếu chuẩn |
| --- | ---: | --- | --- |
| `MIT` | 163 | First-party & Workspace npm dependencies (OSI-approved) | https://spdx.org/licenses/MIT.html |
| `Apache-2.0` | 43 | First-party & Workspace npm dependencies (OSI-approved) | https://spdx.org/licenses/Apache-2.0.html |
| `ISC` | 21 | First-party & Workspace npm dependencies (OSI-approved) | https://spdx.org/licenses/ISC.html |
| `MPL-2.0` | 12 | First-party & Workspace npm dependencies (OSI-approved) | https://spdx.org/licenses/MPL-2.0.html |
| `BSD-3-Clause` | 10 | First-party & Workspace npm dependencies (OSI-approved) | https://spdx.org/licenses/BSD-3-Clause.html |
| `AGPL-3.0-only` | 2 | External OCI Container (network boundary only) | https://spdx.org/licenses/AGPL-3.0-only.html |
| `BSD-2-Clause` | 2 | First-party & Workspace npm dependencies (OSI-approved) | https://spdx.org/licenses/BSD-2-Clause.html |
| `PostgreSQL` | 2 | External OCI Container (network boundary only) | https://spdx.org/licenses/PostgreSQL.html |
| `(MIT OR Apache-2.0)` | 1 | First-party & Workspace npm dependencies (OSI-approved) | https://spdx.org/licenses/MIT.html |
| `EPL-2.0 OR BSD-3-Clause` | 1 | External OCI Container (network boundary only) | https://spdx.org/licenses/EPL-2.0.html |
| `GPL-2.0-only` | 1 | External OCI Container (network boundary only) | https://spdx.org/licenses/GPL-2.0-only.html |
| `NocoBase License Agreement (2026-02-24; Apache-2.0 + Clauses 4.2, 5.1-5.4)` | 1 | External OCI Container (network boundary only) | https://www.nocobase.com/en/agreement |
| `SSPL-1.0` | 1 | External OCI Container (network boundary only) | https://www.mongodb.com/legal/licensing/server-side-public-license |

## 2. Thành phần First-Party của Nhóm CTU-OpenPaw (12 packages — `Apache-2.0`)

| Package | Phiên bản | Giấy phép | Bản quyền |
| --- | --- | --- | --- |
| `@dx/agent-worker` | `0.4.3` | `Apache-2.0` | Copyright (C) 2026 CTU-OpenPaw |
| `@dx/api` | `0.4.3` | `Apache-2.0` | Copyright (C) 2026 CTU-OpenPaw |
| `@dx/contracts` | `0.4.3` | `Apache-2.0` | Copyright (C) 2026 CTU-OpenPaw |
| `@dx/file-scanner` | `0.4.3` | `Apache-2.0` | Copyright (C) 2026 CTU-OpenPaw |
| `@latticedx/plugin-action-bridge` | `0.4.3` | `Apache-2.0` | Copyright (C) 2026 CTU-OpenPaw |
| `@latticedx/plugin-dxos-ai` | `0.4.3` | `Apache-2.0` | Copyright (C) 2026 CTU-OpenPaw |
| `@latticedx/plugin-dxos-blocks` | `0.4.3` | `Apache-2.0` | Copyright (C) 2026 CTU-OpenPaw |
| `@latticedx/plugin-dxos-para` | `0.4.3` | `Apache-2.0` | Copyright (C) 2026 CTU-OpenPaw |
| `@latticedx/plugin-dxos-studio` | `0.4.3` | `Apache-2.0` | Copyright (C) 2026 CTU-OpenPaw |
| `@latticedx/plugin-enterprise-auth` | `0.4.3` | `Apache-2.0` | Copyright (C) 2026 CTU-OpenPaw |
| `@latticedx/plugin-lattice-foundation` | `0.4.3` | `Apache-2.0` | Copyright (C) 2026 CTU-OpenPaw |
| `@latticedx/uc1-procurement` | `0.4.3` | `Apache-2.0` | Copyright (C) 2026 CTU-OpenPaw |

## 3. Toàn bộ Thư viện npm Bên thứ ba (230 packages — Trực tiếp, Bắc cầu & Đóng gói)

| # | Package | Phiên bản | Giấy phép (SPDX) | Bản quyền / Tác giả | PURL / Nguồn |
| ---: | --- | --- | --- | --- | --- |
| 1 | `@dagrejs/dagre` | `3.1.3` | `MIT` | Copyright (c) 2012-2014 Chris Pettitt | [repo](https://github.com/dagrejs/dagre) |
| 2 | `@dagrejs/graphlib` | `4.0.6` | `MIT` | Copyright (c) 2012-2014 Chris Pettitt | [repo](https://github.com/dagrejs/graphlib) |
| 3 | `@esbuild/aix-ppc64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/aix-ppc64@0.28.2` |
| 4 | `@esbuild/android-arm` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/android-arm@0.28.2` |
| 5 | `@esbuild/android-arm64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/android-arm64@0.28.2` |
| 6 | `@esbuild/android-x64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/android-x64@0.28.2` |
| 7 | `@esbuild/darwin-arm64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/darwin-arm64@0.28.2` |
| 8 | `@esbuild/darwin-x64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/darwin-x64@0.28.2` |
| 9 | `@esbuild/freebsd-arm64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/freebsd-arm64@0.28.2` |
| 10 | `@esbuild/freebsd-x64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/freebsd-x64@0.28.2` |
| 11 | `@esbuild/linux-arm` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/linux-arm@0.28.2` |
| 12 | `@esbuild/linux-arm64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/linux-arm64@0.28.2` |
| 13 | `@esbuild/linux-ia32` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/linux-ia32@0.28.2` |
| 14 | `@esbuild/linux-loong64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/linux-loong64@0.28.2` |
| 15 | `@esbuild/linux-mips64el` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/linux-mips64el@0.28.2` |
| 16 | `@esbuild/linux-ppc64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/linux-ppc64@0.28.2` |
| 17 | `@esbuild/linux-riscv64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/linux-riscv64@0.28.2` |
| 18 | `@esbuild/linux-s390x` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/linux-s390x@0.28.2` |
| 19 | `@esbuild/linux-x64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/linux-x64@0.28.2` |
| 20 | `@esbuild/netbsd-arm64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/netbsd-arm64@0.28.2` |
| 21 | `@esbuild/netbsd-x64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/netbsd-x64@0.28.2` |
| 22 | `@esbuild/openbsd-arm64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/openbsd-arm64@0.28.2` |
| 23 | `@esbuild/openbsd-x64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/openbsd-x64@0.28.2` |
| 24 | `@esbuild/openharmony-arm64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/openharmony-arm64@0.28.2` |
| 25 | `@esbuild/sunos-x64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/sunos-x64@0.28.2` |
| 26 | `@esbuild/win32-arm64` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/win32-arm64@0.28.2` |
| 27 | `@esbuild/win32-ia32` | `0.28.2` | `MIT` | Retains upstream author copyright | `pkg:npm/%40esbuild/win32-ia32@0.28.2` |
| 28 | `@esbuild/win32-x64` | `0.28.2` | `MIT` | Retains upstream author copyright | [repo](https://github.com/evanw/esbuild) |
| 29 | `@fastify/ajv-compiler` | `4.0.6` | `MIT` | Copyright (c) 2022-present The Fastify team <https://github.com/fastify/fastify#team> | [repo](https://github.com/fastify/ajv-compiler#readme) |
| 30 | `@fastify/error` | `4.2.0` | `MIT` | Copyright (c) 2020 Fastify | [repo](https://github.com/fastify/fastify-error#readme) |
| 31 | `@fastify/fast-json-stringify-compiler` | `5.1.0` | `MIT` | Copyright (c) 2022-present The Fastify team <https://github.com/fastify/fastify#team> | [repo](https://github.com/fastify/fast-json-stringify-compiler#readme) |
| 32 | `@fastify/forwarded` | `3.0.2` | `MIT` | Copyright (c) 2014-2017 Douglas Christopher Wilson; Copyright (c) 2021-present The Fastify team <https://github.com/fastify/fastify#team> | [repo](https://github.com/fastify/forwarded#readme) |
| 33 | `@fastify/merge-json-schemas` | `0.2.1` | `MIT` | Copyright (c) 2024 Fastify | [repo](https://github.com/fastify/merge-json-schemas#readme) |
| 34 | `@fastify/proxy-addr` | `5.1.1` | `MIT` | Copyright (c) 2014-2016 Douglas Christopher Wilson; Copyright (c) 2021-present The Fastify team <https://github.com/fastify/fastify#team> | [repo](https://github.com/fastify/proxy-addr#readme) |
| 35 | `@fastify/rate-limit` | `11.3.0` | `MIT` | Copyright (c) 2018-present The Fastify team <https://github.com/fastify/fastify#team> | [repo](https://github.com/fastify/fastify-rate-limit#readme) |
| 36 | `@jridgewell/resolve-uri` | `3.1.2` | `MIT` | Copyright 2019 Justin Ridgewell <jridgewell@google.com> | [repo](https://github.com/jridgewell/resolve-uri) |
| 37 | `@jridgewell/sourcemap-codec` | `1.6.0` | `MIT` | Copyright 2024 Justin Ridgewell <justin@ridgewell.name> | [repo](https://github.com/jridgewell/sourcemaps/tree/main/packages/sourcemap-codec) |
| 38 | `@jridgewell/trace-mapping` | `0.3.31` | `MIT` | Copyright 2024 Justin Ridgewell <justin@ridgewell.name> | [repo](https://github.com/jridgewell/sourcemaps/tree/main/packages/trace-mapping) |
| 39 | `@lukeed/ms` | `2.0.2` | `MIT` | Copyright (c) Luke Edwards <luke.edwards05@gmail.com> (lukeed.com) | [repo](https://github.com/lukeed/ms) |
| 40 | `@mapbox/jsonlint-lines-primitives` | `2.0.3` | `MIT` | Copyright (c) 2012 Zachary Carter | [repo](https://github.com/mapbox/jsonlint) |
| 41 | `@mapbox/point-geometry` | `1.1.0` | `ISC` | Copyright (c) 2024, Mapbox; copyright notice and this permission notice appear in all copies. | [repo](https://github.com/mapbox/point-geometry) |
| 42 | `@mapbox/tiny-sdf` | `2.3.0` | `BSD-2-Clause` | Copyright (c) 2016-2024 Mapbox, Inc. | [repo](https://github.com/mapbox/tiny-sdf#readme) |
| 43 | `@mapbox/unitbezier` | `1.0.0` | `BSD-2-Clause` | Copyright (C) 2008 Apple Inc. All Rights Reserved. | [repo](https://github.com/mapbox/unitbezier) |
| 44 | `@mapbox/vector-tile` | `3.0.0` | `BSD-3-Clause` | Copyright (c) 2024, Mapbox | [repo](https://github.com/mapbox/vector-tile-js) |
| 45 | `@maplibre/geojson-vt` | `6.3.3` | `ISC` | Copyright (c) 2025 MapLibre contributors; Copyright (c) 2024, Mapbox | [repo](https://github.com/maplibre/geojson-vt) |
| 46 | `@maplibre/maplibre-gl-style-spec` | `26.9.0` | `ISC` | Copyright (c) 2020, MapLibre contributors; Copyright (c) 2020, Mapbox | [repo](https://maplibre.org/maplibre-style-spec/) |
| 47 | `@maplibre/mlt` | `1.3.0` | `(MIT OR Apache-2.0)` | Copyright (c) 2024 MapLibre contributors; copyright notice that is included in or attached to the work | [repo](https://github.com/maplibre/maplibre-tile-spec/#readme) |
| 48 | `@maplibre/vt-pbf` | `4.3.3` | `MIT` | Copyright (c) 2025 MapLibre contributors; Copyright (c) 2015 Anand Thakker | [repo](https://github.com/maplibre/vt-pbf) |
| 49 | `@oxc-project/types` | `0.152.0` | `MIT` | Copyright (c) 2024-present VoidZero Inc. & Contributors; Copyright (c) 2023 Boshen | [repo](https://oxc.rs) |
| 50 | `@pinojs/redact` | `0.4.0` | `MIT` | Copyright (c) 2025 pinojs contributors | [repo](https://github.com/pinojs/redact#readme) |
| 51 | `@rolldown/binding-android-arm-eabi` | `1.2.12` | `MIT` | Retains upstream author copyright | `pkg:npm/%40rolldown/binding-android-arm-eabi@1.2.12` |
| 52 | `@rolldown/binding-android-arm64` | `1.2.12` | `MIT` | Retains upstream author copyright | `pkg:npm/%40rolldown/binding-android-arm64@1.2.12` |
| 53 | `@rolldown/binding-darwin-arm64` | `1.2.12` | `MIT` | Retains upstream author copyright | `pkg:npm/%40rolldown/binding-darwin-arm64@1.2.12` |
| 54 | `@rolldown/binding-darwin-x64` | `1.2.12` | `MIT` | Retains upstream author copyright | `pkg:npm/%40rolldown/binding-darwin-x64@1.2.12` |
| 55 | `@rolldown/binding-freebsd-x64` | `1.2.12` | `MIT` | Retains upstream author copyright | `pkg:npm/%40rolldown/binding-freebsd-x64@1.2.12` |
| 56 | `@rolldown/binding-linux-arm-gnueabihf` | `1.2.12` | `MIT` | Retains upstream author copyright | `pkg:npm/%40rolldown/binding-linux-arm-gnueabihf@1.2.12` |
| 57 | `@rolldown/binding-linux-arm64-gnu` | `1.2.12` | `MIT` | Retains upstream author copyright | `pkg:npm/%40rolldown/binding-linux-arm64-gnu@1.2.12` |
| 58 | `@rolldown/binding-linux-arm64-musl` | `1.2.12` | `MIT` | Retains upstream author copyright | `pkg:npm/%40rolldown/binding-linux-arm64-musl@1.2.12` |
| 59 | `@rolldown/binding-linux-ppc64-gnu` | `1.2.12` | `MIT` | Retains upstream author copyright | `pkg:npm/%40rolldown/binding-linux-ppc64-gnu@1.2.12` |
| 60 | `@rolldown/binding-linux-s390x-gnu` | `1.2.12` | `MIT` | Retains upstream author copyright | `pkg:npm/%40rolldown/binding-linux-s390x-gnu@1.2.12` |
| 61 | `@rolldown/binding-linux-x64-gnu` | `1.2.12` | `MIT` | Retains upstream author copyright | `pkg:npm/%40rolldown/binding-linux-x64-gnu@1.2.12` |
| 62 | `@rolldown/binding-linux-x64-musl` | `1.2.12` | `MIT` | Retains upstream author copyright | `pkg:npm/%40rolldown/binding-linux-x64-musl@1.2.12` |
| 63 | `@rolldown/binding-openharmony-arm64` | `1.2.12` | `MIT` | Retains upstream author copyright | `pkg:npm/%40rolldown/binding-openharmony-arm64@1.2.12` |
| 64 | `@rolldown/binding-win32-arm64-msvc` | `1.2.12` | `MIT` | Retains upstream author copyright | `pkg:npm/%40rolldown/binding-win32-arm64-msvc@1.2.12` |
| 65 | `@rolldown/binding-win32-x64-msvc` | `1.2.12` | `MIT` | Retains upstream author copyright | [repo](https://rolldown.rs/) |
| 66 | `@rolldown/pluginutils` | `1.0.1` | `MIT` | Copyright (c) 2026-present, rolldown/plugins repository contributors | [repo](https://github.com/rolldown/plugins/tree/main/packages/pluginutils#readme) |
| 67 | `@types/chai` | `5.2.3` | `MIT` | Copyright (c) Microsoft Corporation. | [repo](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/chai) |
| 68 | `@types/d3-color` | `3.1.3` | `MIT` | Copyright (c) Microsoft Corporation. | [repo](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/d3-color) |
| 69 | `@types/d3-drag` | `3.0.7` | `MIT` | Copyright (c) Microsoft Corporation. | [repo](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/d3-drag) |
| 70 | `@types/d3-interpolate` | `3.0.4` | `MIT` | Copyright (c) Microsoft Corporation. | [repo](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/d3-interpolate) |
| 71 | `@types/d3-selection` | `3.0.12` | `MIT` | Copyright (c) Microsoft Corporation. | [repo](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/d3-selection) |
| 72 | `@types/d3-transition` | `3.0.9` | `MIT` | Copyright (c) Microsoft Corporation. | [repo](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/d3-transition) |
| 73 | `@types/d3-zoom` | `3.0.9` | `MIT` | Copyright (c) Microsoft Corporation. | [repo](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/d3-zoom) |
| 74 | `@types/deep-eql` | `4.0.2` | `MIT` | Copyright (c) Microsoft Corporation. | [repo](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/deep-eql) |
| 75 | `@types/estree` | `1.0.9` | `MIT` | Copyright (c) Microsoft Corporation. | [repo](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/estree) |
| 76 | `@types/geojson` | `7946.0.16` | `MIT` | Copyright (c) Microsoft Corporation. | [repo](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/geojson) |
| 77 | `@types/node` | `26.6.4` | `MIT` | Copyright (c) Microsoft Corporation. | [repo](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/node) |
| 78 | `@types/pg` | `8.23.1` | `MIT` | Copyright (c) Microsoft Corporation. | [repo](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/pg) |
| 79 | `@typescript/typescript-aix-ppc64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-aix-ppc64@7.0.2` |
| 80 | `@typescript/typescript-darwin-arm64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-darwin-arm64@7.0.2` |
| 81 | `@typescript/typescript-darwin-x64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-darwin-x64@7.0.2` |
| 82 | `@typescript/typescript-freebsd-arm64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-freebsd-arm64@7.0.2` |
| 83 | `@typescript/typescript-freebsd-x64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-freebsd-x64@7.0.2` |
| 84 | `@typescript/typescript-linux-arm` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-linux-arm@7.0.2` |
| 85 | `@typescript/typescript-linux-arm64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-linux-arm64@7.0.2` |
| 86 | `@typescript/typescript-linux-loong64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-linux-loong64@7.0.2` |
| 87 | `@typescript/typescript-linux-mips64el` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-linux-mips64el@7.0.2` |
| 88 | `@typescript/typescript-linux-ppc64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-linux-ppc64@7.0.2` |
| 89 | `@typescript/typescript-linux-riscv64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-linux-riscv64@7.0.2` |
| 90 | `@typescript/typescript-linux-s390x` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-linux-s390x@7.0.2` |
| 91 | `@typescript/typescript-linux-x64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-linux-x64@7.0.2` |
| 92 | `@typescript/typescript-netbsd-arm64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-netbsd-arm64@7.0.2` |
| 93 | `@typescript/typescript-netbsd-x64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-netbsd-x64@7.0.2` |
| 94 | `@typescript/typescript-openbsd-arm64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-openbsd-arm64@7.0.2` |
| 95 | `@typescript/typescript-openbsd-x64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-openbsd-x64@7.0.2` |
| 96 | `@typescript/typescript-sunos-x64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-sunos-x64@7.0.2` |
| 97 | `@typescript/typescript-win32-arm64` | `7.0.2` | `Apache-2.0` | Retains upstream author copyright | `pkg:npm/%40typescript/typescript-win32-arm64@7.0.2` |
| 98 | `@typescript/typescript-win32-x64` | `7.0.2` | `Apache-2.0` | Microsoft Corp. | [repo](https://www.typescriptlang.org/) |
| 99 | `@vitest/mocker` | `5.0.3` | `MIT` | Copyright (c) 2021-Present VoidZero Inc. and Vitest contributors | [repo](https://github.com/vitest-dev/vitest/tree/main/packages/mocker) |
| 100 | `@vitest/spy` | `5.0.3` | `MIT` | Copyright (c) 2021-Present VoidZero Inc. and Vitest contributors | [repo](https://vitest.dev/api/mock) |
| 101 | `@xyflow/react` | `12.12.1` | `MIT` | Copyright (c) 2019-2025 webkid GmbH | [repo](https://reactflow.dev) |
| 102 | `@xyflow/system` | `0.0.84` | `MIT` | Copyright (c) 2019-2025 webkid GmbH | [repo](https://github.com/xyflow/xyflow) |
| 103 | `abstract-logging` | `2.0.1` | `MIT` | James Sumners <james.sumners@gmail.com> | [repo](https://github.com/jsumners/abstract-logging#readme) |
| 104 | `ajv-formats` | `3.0.1` | `MIT` | Copyright (c) 2020 Evgeny Poberezkin | [repo](https://github.com/ajv-validator/ajv-formats#readme) |
| 105 | `ajv` | `8.20.0` | `MIT` | Copyright (c) 2015-2021 Evgeny Poberezkin | [repo](https://ajv.js.org) |
| 106 | `assertion-error` | `2.0.1` | `MIT` | Copyright (c) 2013 Jake Luer jake@qualiancy.com (http://qualiancy.com) | [repo](https://github.com/chaijs/assertion-error) |
| 107 | `atomic-sleep` | `1.0.0` | `MIT` | Copyright (c) 2020 David Mark Clements | [repo](https://github.com/davidmarkclements/atomic-sleep#readme) |
| 108 | `avvio` | `9.3.0` | `MIT` | Copyright (c) 2016-2020 Matteo Collina; Copyright (c) 2020-present The Fastify team <https://github.com/fastify/fastify#team> | [repo](https://github.com/fastify/avvio#readme) |
| 109 | `bidi-js` | `1.1.0` | `MIT` | Copyright (c) 2021 Jason Johnston | [repo](https://github.com/lojjic/bidi-js) |
| 110 | `chai` | `6.3.0` | `MIT` | Copyright (c) 2017 Chai.js Assertion Library | [repo](http://chaijs.com) |
| 111 | `classcat` | `5.0.5` | `MIT` | Copyright © Jorge Bucaran <<https://jorgebucaran.com>> | [repo](https://github.com/jorgebucaran/classcat) |
| 112 | `cookie` | `1.1.1` | `MIT` | Copyright (c) 2012-2014 Roman Shtylman <shtylman@gmail.com>; Copyright (c) 2015 Douglas Christopher Wilson <doug@somethingdoug.com> | [repo](https://github.com/jshttp/cookie) |
| 113 | `d3-color` | `3.1.1` | `ISC` | Copyright 2010-2026 Mike Bostock | [repo](https://d3js.org/d3-color/) |
| 114 | `d3-dispatch` | `3.0.2` | `ISC` | Copyright 2010-2026 Mike Bostock | [repo](https://d3js.org/d3-dispatch/) |
| 115 | `d3-drag` | `3.0.1` | `ISC` | Copyright 2010-2026 Mike Bostock | [repo](https://d3js.org/d3-drag/) |
| 116 | `d3-ease` | `3.0.2` | `BSD-3-Clause` | Copyright 2010-2026 Mike Bostock; Copyright 2001 Robert Penner | [repo](https://d3js.org/d3-ease/) |
| 117 | `d3-interpolate` | `3.0.2` | `ISC` | Copyright 2010-2026 Mike Bostock | [repo](https://d3js.org/d3-interpolate/) |
| 118 | `d3-selection` | `3.0.1` | `ISC` | Copyright 2010-2026 Mike Bostock | [repo](https://d3js.org/d3-selection/) |
| 119 | `d3-timer` | `3.0.2` | `ISC` | Copyright 2010-2026 Mike Bostock | [repo](https://d3js.org/d3-timer/) |
| 120 | `d3-transition` | `3.0.2` | `ISC` | Copyright 2010-2026 Mike Bostock | [repo](https://d3js.org/d3-transition/) |
| 121 | `d3-zoom` | `3.0.1` | `ISC` | Copyright 2010-2026 Mike Bostock | [repo](https://d3js.org/d3-zoom/) |
| 122 | `dequal` | `2.0.3` | `MIT` | Copyright (c) Luke Edwards <luke.edwards05@gmail.com> (lukeed.com) | [repo](https://github.com/lukeed/dequal) |
| 123 | `detect-libc` | `2.1.2` | `Apache-2.0` | copyright notice that is included in or attached to the work; copyright license to reproduce, prepare Derivative Works of, | [repo](https://github.com/lovell/detect-libc) |
| 124 | `earcut` | `3.2.4` | `ISC` | Copyright (c) 2026, Mapbox | [repo](https://github.com/mapbox/earcut) |
| 125 | `es-module-lexer` | `2.3.2` | `MIT` | Copyright (C) 2018-2022 Guy Bedford | [repo](https://github.com/guybedford/es-module-lexer#readme) |
| 126 | `esbuild` | `0.28.2` | `MIT` | Copyright (c) 2020 Evan Wallace | [repo](https://github.com/evanw/esbuild) |
| 127 | `estree-walker` | `3.0.3` | `MIT` | Copyright (c) 2015-20 [these people](https://github.com/Rich-Harris/estree-walker/graphs/contributors) | [repo](https://github.com/Rich-Harris/estree-walker) |
| 128 | `expect-type` | `1.4.0` | `Apache-2.0` | Copyright 2024 Misha Kaletsky; copyright notice that is included in or attached to the work | [repo](https://github.com/mmkal/expect-type#readme) |
| 129 | `fast-decode-uri-component` | `1.0.1` | `MIT` | Copyright (c) 2018 Tomas Della Vedova; Copyright (c) 2017 Justin Ridgewell | [repo](https://github.com/delvedor/fast-decode-uri-component#readme) |
| 130 | `fast-deep-equal` | `3.1.3` | `MIT` | Copyright (c) 2017 Evgeny Poberezkin | [repo](https://github.com/epoberezkin/fast-deep-equal#readme) |
| 131 | `fast-json-stringify` | `7.0.1` | `MIT` | Copyright (c) 2016-present Matteo Collina; Copyright (c) 2016-present The Fastify team <https://github.com/fastify/fastify#team> | [repo](https://github.com/fastify/fast-json-stringify#readme) |
| 132 | `fast-querystring` | `1.1.2` | `MIT` | Copyright (c) 2022 Yagiz Nizipli | [repo](https://github.com/anonrig/fast-querystring) |
| 133 | `fast-uri` | `3.1.9` | `BSD-3-Clause` | Copyright (c) 2011-2021, Gary Court until https://github.com/garycourt/uri-js/commit/a1acf730b4bba3f1097c9f52e7d9d3aba8cdcaae; Copyright (c) 2021-present The Fastify team <https://github.com/fastify/fastify#team> | [repo](https://github.com/fastify/fast-uri) |
| 134 | `fast-uri` | `4.2.3` | `BSD-3-Clause` | Copyright (c) 2011-2021, Gary Court until https://github.com/garycourt/uri-js/commit/a1acf730b4bba3f1097c9f52e7d9d3aba8cdcaae; Copyright (c) 2021-present The Fastify team <https://github.com/fastify/fastify#team> | [repo](https://github.com/fastify/fast-uri) |
| 135 | `fastify-plugin` | `6.0.1` | `MIT` | Copyright (c) 2017-present The Fastify team <https://github.com/fastify/fastify#team> | [repo](https://github.com/fastify/fastify-plugin#readme) |
| 136 | `fastify` | `5.12.8` | `MIT` | Copyright (c) 2016-present The Fastify team <https://github.com/fastify/fastify#team> | [repo](https://fastify.dev/) |
| 137 | `fastq` | `1.20.3` | `ISC` | Copyright (c) 2015-2020, Matteo Collina <matteo.collina@gmail.com>; copyright notice and this permission notice appear in all copies. | [repo](https://github.com/mcollina/fastq#readme) |
| 138 | `fdir` | `6.5.0` | `MIT` | Copyright 2023 Abdullah Atta | [repo](https://github.com/thecodrr/fdir#readme) |
| 139 | `find-my-way` | `9.10.2` | `MIT` | Copyright (c) 2017-2019 Tomas Della Vedova | [repo](https://github.com/delvedor/find-my-way#readme) |
| 140 | `fsevents` | `2.3.3` | `MIT` | Retains upstream author copyright | `pkg:npm/fsevents@2.3.3` |
| 141 | `gl-matrix` | `3.4.4` | `MIT` | Copyright (c) 2015-2025, Brandon Jones, Colin MacKenzie IV. | [repo](http://glmatrix.net) |
| 142 | `ip-address` | `10.7.7` | `MIT` | Copyright (C) 2011 by Beau Gunderson | [repo](https://github.com/beaugunderson/ip-address) |
| 143 | `ipaddr.js` | `2.5.0` | `MIT` | Copyright (C) 2011-2017 whitequark <whitequark@whitequark.org> | [repo](https://github.com/whitequark/ipaddr.js) |
| 144 | `jose` | `6.2.12` | `MIT` | Copyright (c) 2018 Filip Skokan | [repo](https://github.com/panva/jose) |
| 145 | `jose` | `6.2.15` | `MIT` | Copyright (c) 2018 Filip Skokan | [repo](https://github.com/panva/jose) |
| 146 | `json-schema-ref-resolver` | `3.0.0` | `MIT` | Copyright (c) 2023 Fastify | [repo](https://github.com/fastify/json-schema-ref-resolver#readme) |
| 147 | `json-schema-traverse` | `1.0.0` | `MIT` | Copyright (c) 2017 Evgeny Poberezkin | [repo](https://github.com/epoberezkin/json-schema-traverse#readme) |
| 148 | `json-stringify-pretty-compact` | `4.0.0` | `MIT` | Copyright (c) 2014, 2016, 2017, 2019, 2021, 2022 Simon Lydell | [repo](https://github.com/lydell/json-stringify-pretty-compact) |
| 149 | `kdbush` | `4.1.0` | `ISC` | Copyright (c) 2026, Vladimir Agafonkin | [repo](https://github.com/mourner/kdbush) |
| 150 | `light-my-request` | `6.6.0` | `BSD-3-Clause` | Copyright (c) 2017 The Fastify Team; Copyright (c) 2012-2017, Project contributors | [repo](https://github.com/fastify/light-my-request#readme) |
| 151 | `lightningcss-android-arm64` | `1.33.0` | `MPL-2.0` | Retains upstream author copyright | `pkg:npm/lightningcss-android-arm64@1.33.0` |
| 152 | `lightningcss-darwin-arm64` | `1.33.0` | `MPL-2.0` | Retains upstream author copyright | `pkg:npm/lightningcss-darwin-arm64@1.33.0` |
| 153 | `lightningcss-darwin-x64` | `1.33.0` | `MPL-2.0` | Retains upstream author copyright | `pkg:npm/lightningcss-darwin-x64@1.33.0` |
| 154 | `lightningcss-freebsd-x64` | `1.33.0` | `MPL-2.0` | Retains upstream author copyright | `pkg:npm/lightningcss-freebsd-x64@1.33.0` |
| 155 | `lightningcss-linux-arm-gnueabihf` | `1.33.0` | `MPL-2.0` | Retains upstream author copyright | `pkg:npm/lightningcss-linux-arm-gnueabihf@1.33.0` |
| 156 | `lightningcss-linux-arm64-gnu` | `1.33.0` | `MPL-2.0` | Retains upstream author copyright | `pkg:npm/lightningcss-linux-arm64-gnu@1.33.0` |
| 157 | `lightningcss-linux-arm64-musl` | `1.33.0` | `MPL-2.0` | Retains upstream author copyright | `pkg:npm/lightningcss-linux-arm64-musl@1.33.0` |
| 158 | `lightningcss-linux-x64-gnu` | `1.33.0` | `MPL-2.0` | Retains upstream author copyright | `pkg:npm/lightningcss-linux-x64-gnu@1.33.0` |
| 159 | `lightningcss-linux-x64-musl` | `1.33.0` | `MPL-2.0` | Retains upstream author copyright | `pkg:npm/lightningcss-linux-x64-musl@1.33.0` |
| 160 | `lightningcss-win32-arm64-msvc` | `1.33.0` | `MPL-2.0` | Retains upstream author copyright | `pkg:npm/lightningcss-win32-arm64-msvc@1.33.0` |
| 161 | `lightningcss-win32-x64-msvc` | `1.33.0` | `MPL-2.0` | Retains upstream author copyright | [repo](https://github.com/parcel-bundler/lightningcss) |
| 162 | `lightningcss` | `1.33.0` | `MPL-2.0` | Retains upstream author copyright | [repo](https://github.com/parcel-bundler/lightningcss) |
| 163 | `magic-string` | `1.4.3` | `MIT` | Copyright 2018 Rich Harris | [repo](https://github.com/Rich-Harris/magic-string) |
| 164 | `maplibre-gl` | `6.19.0` | `BSD-3-Clause` | Copyright (c) 2023, MapLibre contributors; Copyright (c) 2020, Mapbox | [repo](https://maplibre.org/) |
| 165 | `minimist` | `1.2.8` | `MIT` | COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER | [repo](https://github.com/minimistjs/minimist) |
| 166 | `murmurhash-js` | `1.0.0` | `MIT` | Gary Court | [repo](https://github.com/mikolalysenko/murmurhash-js) |
| 167 | `nanoid` | `3.3.20` | `MIT` | Copyright 2017 Andrey Sitnik <andrey@sitnik.ru>; COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER | [repo](https://github.com/ai/nanoid) |
| 168 | `oauth4webapi` | `3.8.8` | `MIT` | Copyright (c) 2022 Filip Skokan | [repo](https://github.com/panva/oauth4webapi) |
| 169 | `obug` | `2.2.1` | `MIT` | Copyright © 2025-PRESENT Kevin Deng (https://github.com/sxzz); Copyright (c) 2014-2017 TJ Holowaychuk <tj@vision-media.ca> | [repo](https://github.com/sxzz/obug#readme) |
| 170 | `on-exit-leak-free` | `2.1.2` | `MIT` | Copyright (c) 2021 Matteo Collina | [repo](https://github.com/mcollina/on-exit-or-gc#readme) |
| 171 | `openid-client` | `6.8.9` | `MIT` | Copyright (c) 2016 Filip Skokan | [repo](https://github.com/panva/openid-client) |
| 172 | `pbf` | `5.2.0` | `BSD-3-Clause` | Copyright (c) 2026, Mapbox | [repo](https://github.com/mapbox/pbf) |
| 173 | `pg-cloudflare` | `1.4.1` | `MIT` | Copyright (c) 2010 - 2021 Brian Carlson | [repo](https://github.com/brianc/node-postgres) |
| 174 | `pg-connection-string` | `2.14.1` | `MIT` | Copyright (c) 2014 Iced Development | [repo](https://github.com/brianc/node-postgres/tree/master/packages/pg-connection-string) |
| 175 | `pg-int8` | `1.0.1` | `ISC` | Copyright © 2017, Charmander <~@charmander.me>; copyright notice and this permission notice appear in all copies. | [repo](https://github.com/charmander/pg-int8) |
| 176 | `pg-pool` | `3.14.0` | `MIT` | Copyright (c) 2017 Brian M. Carlson | [repo](https://github.com/brianc/node-postgres/tree/master/packages/pg-pool#readme) |
| 177 | `pg-protocol` | `1.16.1` | `MIT` | Copyright (c) 2010 - 2021 Brian Carlson | [repo](https://github.com/brianc/node-postgres) |
| 178 | `pg-types` | `2.2.0` | `MIT` | Brian M. Carlson | [repo](https://github.com/brianc/node-pg-types) |
| 179 | `pg` | `8.23.1` | `MIT` | Copyright (c) 2010 - 2021 Brian Carlson | [repo](https://github.com/brianc/node-postgres) |
| 180 | `pgpass` | `1.0.5` | `MIT` | Hannes Hörl <hannes.hoerl+pgpass@snowreporter.com> | [repo](https://github.com/hoegaarden/pgpass) |
| 181 | `picocolors` | `1.1.1` | `ISC` | Copyright (c) 2021-2024 Oleksii Raspopov, Kostiantyn Denysov, Anton Verinov; copyright notice and this permission notice appear in all copies. | [repo](https://github.com/alexeyraspopov/picocolors) |
| 182 | `picomatch` | `4.0.7` | `MIT` | Copyright (c) 2017-present, Jon Schlinkert. | [repo](https://github.com/micromatch/picomatch) |
| 183 | `pino-abstract-transport` | `3.0.0` | `MIT` | Copyright (c) 2021 pino | [repo](https://github.com/pinojs/pino-abstract-transport#readme) |
| 184 | `pino-std-serializers` | `7.1.0` | `MIT` | Copyright Mateo Collina, David Mark Clements, James Sumners | [repo](https://github.com/pinojs/pino-std-serializers#readme) |
| 185 | `pino` | `10.4.0` | `MIT` | Copyright (c) 2016-present Matteo Collina, David Mark Clements and the Pino contributors listed at <https://github.com/pinojs/pino#the-team> and in the README file. | [repo](https://getpino.io) |
| 186 | `postcss` | `8.5.29` | `MIT` | Copyright 2013 Andrey Sitnik <andrey@sitnik.es>; COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER | [repo](https://postcss.org/) |
| 187 | `postgres-array` | `2.0.0` | `MIT` | Copyright (c) Ben Drucker <bvdrucker@gmail.com> (bendrucker.me) | [repo](https://github.com/bendrucker/postgres-array) |
| 188 | `postgres-bytea` | `1.0.1` | `MIT` | Copyright (c) Ben Drucker <bvdrucker@gmail.com> (bendrucker.me) | [repo](https://github.com/bendrucker/postgres-bytea) |
| 189 | `postgres-date` | `1.0.7` | `MIT` | Copyright (c) Ben Drucker <bvdrucker@gmail.com> (bendrucker.me) | [repo](https://github.com/bendrucker/postgres-date) |
| 190 | `postgres-interval` | `1.2.0` | `MIT` | Copyright (c) Ben Drucker <bvdrucker@gmail.com> (bendrucker.me) | [repo](https://github.com/bendrucker/postgres-interval) |
| 191 | `potpack` | `2.1.0` | `ISC` | Copyright (c) 2025, Mapbox | [repo](https://mapbox.github.io/potpack/) |
| 192 | `process-warning` | `4.0.1` | `MIT` | Copyright (c) Fastify | [repo](https://github.com/fastify/fastify-warning#readme) |
| 193 | `process-warning` | `5.1.0` | `MIT` | Copyright (c) 2020-present The Fastify team <https://github.com/fastify/fastify#team> | [repo](https://github.com/fastify/fastify-warning#readme) |
| 194 | `protocol-buffers-schema` | `3.6.1` | `MIT` | Copyright (c) 2014 Mathias Buus | [repo](https://github.com/mafintosh/protocol-buffers-schema) |
| 195 | `quick-format-unescaped` | `4.0.4` | `MIT` | Copyright (c) 2016-2019 David Mark Clements | [repo](https://github.com/davidmarkclements/quick-format#readme) |
| 196 | `quickselect` | `3.0.0` | `ISC` | Copyright (c) 2024, Vladimir Agafonkin | `pkg:npm/quickselect@3.0.0` |
| 197 | `react-dom` | `19.3.1` | `MIT` | Copyright (c) Meta Platforms, Inc. and affiliates. | [repo](https://react.dev/) |
| 198 | `react` | `19.3.1` | `MIT` | Copyright (c) Meta Platforms, Inc. and affiliates. | [repo](https://react.dev/) |
| 199 | `real-require` | `1.0.0` | `MIT` | Copyright (c) 2021 Paolo Insogna and the real-require contributors | [repo](https://github.com/pinojs/real-require) |
| 200 | `require-from-string` | `2.0.2` | `MIT` | Copyright (c) Vsevolod Strukchinsky <floatdrop@gmail.com> (github.com/floatdrop) | [repo](https://github.com/floatdrop/require-from-string) |
| 201 | `ret` | `0.5.0` | `MIT` | Copyright (C) 2011 by fent | [repo](https://github.com/fent/ret.js) |
| 202 | `reusify` | `1.1.0` | `MIT` | Copyright (c) 2015-2024 Matteo Collina | [repo](https://github.com/mcollina/reusify#readme) |
| 203 | `rfdc` | `1.4.1` | `MIT` | Copyright 2019 "David Mark Clements <david.mark.clements@gmail.com>" | [repo](https://github.com/davidmarkclements/rfdc#readme) |
| 204 | `rolldown` | `1.2.12` | `MIT` | Copyright (c) 2024-present VoidZero Inc. & Contributors | [repo](https://rolldown.rs/) |
| 205 | `safe-regex2` | `5.1.1` | `MIT` | Copyright (c) 2019-present The Fastify team <https://github.com/fastify/fastify#team> | [repo](https://github.com/fastify/safe-regex2) |
| 206 | `safe-stable-stringify` | `2.5.0` | `MIT` | Copyright (c) Ruben Bridgewater | [repo](https://github.com/BridgeAR/safe-stable-stringify#readme) |
| 207 | `scheduler` | `0.28.0` | `MIT` | Copyright (c) Meta Platforms, Inc. and affiliates. | [repo](https://react.dev/) |
| 208 | `secure-json-parse` | `4.1.0` | `BSD-3-Clause` | Copyright (c) 2019, Sideway Inc, and project contributors; Copyright (c) 2019-present The Fastify team | [repo](https://github.com/fastify/secure-json-parse#readme) |
| 209 | `semver` | `7.8.5` | `ISC` | Copyright (c) Isaac Z. Schlueter and Contributors; copyright notice and this permission notice appear in all copies. | [repo](https://github.com/npm/node-semver) |
| 210 | `set-cookie-parser` | `2.7.2` | `MIT` | Copyright (c) 2015 Nathan Friedly <nathan@nfriedly.com> (http://nfriedly.com/) | [repo](https://github.com/nfriedly/set-cookie-parser) |
| 211 | `sonic-boom` | `4.2.1` | `MIT` | Copyright (c) 2017 Matteo Collina | [repo](https://github.com/pinojs/sonic-boom#readme) |
| 212 | `source-map-js` | `1.2.2` | `BSD-3-Clause` | Copyright (c) 2009-2011, Mozilla Foundation and contributors | [repo](https://github.com/7rulnik/source-map-js) |
| 213 | `split2` | `4.2.0` | `ISC` | Copyright (c) 2014-2018, Matteo Collina <hello@matteocollina.com>; copyright notice and this permission notice appear in all copies. | [repo](https://github.com/mcollina/split2) |
| 214 | `std-env` | `4.3.0` | `MIT` | Copyright (c) Pooya Parsa <pooya@pi0.io> | [repo](https://github.com/unjs/std-env) |
| 215 | `thread-stream` | `4.2.0` | `MIT` | Copyright (c) 2021 Matteo Collina | [repo](https://github.com/mcollina/thread-stream#readme) |
| 216 | `tinybench` | `6.2.0` | `MIT` | Copyright (c) 2022 Tinylibs | [repo](https://github.com/tinylibs/tinybench#readme) |
| 217 | `tinyexec` | `1.3.1` | `MIT` | Copyright (c) 2024 Tinylibs | [repo](https://github.com/tinylibs/tinyexec#readme) |
| 218 | `tinyglobby` | `0.2.17` | `MIT` | Copyright (c) 2024 Madeline Gurriarán | [repo](https://superchupu.dev/tinyglobby) |
| 219 | `tinyqueue` | `3.0.0` | `ISC` | Copyright (c) 2017, Vladimir Agafonkin | [repo](https://github.com/mourner/tinyqueue) |
| 220 | `toad-cache` | `3.7.4` | `MIT` | Copyright (c) 2023 Igor Savin | [repo](https://github.com/kibertoad/toad-cache) |
| 221 | `tsx` | `4.23.15` | `MIT` | Copyright (c) Hiroki Osame <hiroki.osame@gmail.com> | [repo](https://tsx.hirok.io) |
| 222 | `typescript` | `7.0.2` | `Apache-2.0` | Microsoft Corp. | [repo](https://www.typescriptlang.org/) |
| 223 | `undici-types` | `8.9.0` | `MIT` | Copyright (c) Matteo Collina and Undici contributors | [repo](https://undici.nodejs.org) |
| 224 | `use-sync-external-store` | `1.7.0` | `MIT` | Copyright (c) Meta Platforms, Inc. and affiliates. | [repo](https://github.com/react/react) |
| 225 | `vite` | `8.3.2` | `MIT` | Copyright (c) 2019-present, VoidZero Inc. and Vite contributors | [repo](https://vite.dev) |
| 226 | `vitest` | `5.0.3` | `MIT` | Copyright (c) 2021-Present VoidZero Inc. and Vitest contributors | [repo](https://vitest.dev) |
| 227 | `why-is-node-running` | `3.2.1` | `MIT` | Copyright (c) 2016 Mathias Buus | [repo](https://github.com/mafintosh/why-is-node-running) |
| 228 | `xtend` | `4.0.2` | `MIT` | Copyright (c) 2012-2014 Raynos. | [repo](https://github.com/Raynos/xtend) |
| 229 | `zustand` | `4.5.7` | `MIT` | Copyright (c) 2019 Paul Henschel | [repo](https://github.com/pmndrs/zustand) |
| 230 | `zustand` | `5.1.0` | `MIT` | Copyright (c) 2019 Paul Henschel | [repo](https://github.com/pmndrs/zustand) |

## 4. Dịch vụ Container OCI Bên ngoài (18 images — Khóa `@sha256:`, Tách biên Mạng)

| # | OCI Image | Digest / Phiên bản | Giấy phép (SPDX / Upstream) | Tệp Compose |
| ---: | --- | --- | --- | --- |
| 1 | `adorsys/keycloak-config-cli:6.5.1-26` | `sha256:1b22dfaa9ae0c71f74b…` | `Apache-2.0` | `prod.yml` |
| 2 | `apache/apisix:3.19.0-debian` | `sha256:9a7e45dc943fbf10ec9…` | `Apache-2.0` | `core.yml,prod.yml` |
| 3 | `caddy:2.10-alpine` | `sha256:4c6e91c6ed0e2fa03ef…` | `Apache-2.0` | `prod.yml` |
| 4 | `clamav/clamav:1.5.5` | `sha256:12177441d1b40cef3c4…` | `GPL-2.0-only` | `core.yml,prod.yml` |
| 5 | `eclipse-mosquitto:2.0.21` | `sha256:94f5a3d7deafa59fa34…` | `EPL-2.0 OR BSD-3-Clause` | `iiot.yml,prod.yml` |
| 6 | `fiware/orion-ld:1.12.0` | `sha256:f562a93ed84cccae050…` | `AGPL-3.0-only` | `integration.yml,prod.yml` |
| 7 | `gotenberg/gotenberg:8.20.1` | `sha256:cda4386c7ed38f18bc6…` | `MIT` | `prod.yml` |
| 8 | `grafana/grafana-oss:11.5.8` | `sha256:b8121de93047fd77c77…` | `AGPL-3.0-only` | `prod.yml` |
| 9 | `mongo:8.0` | `sha256:479e85ced54ffb8a40d…` | `SSPL-1.0` | `integration.yml,prod.yml` |
| 10 | `nocobase/nocobase:2.2.50` | `sha256:04b75164936e7314ef7…` | `NocoBase License Agreement (2026-02-24; Apache-2.0 + Clauses 4.2, 5.1-5.4)` | `native-rehearsal.yml,nocobase.yml,prod.yml` |
| 11 | `nodered/node-red:4.0.9` | `sha256:0b295b3a14c51254856…` | `Apache-2.0` | `iiot.yml,prod.yml` |
| 12 | `otel/opentelemetry-collector-contrib:0.123.0` | `sha256:e39311df1f3d941923c…` | `Apache-2.0` | `prod.yml` |
| 13 | `pgvector/pgvector:0.8.1-pg16` | `sha256:33198da2828a14c3034…` | `PostgreSQL` | `native-rehearsal.yml,nocobase.yml,prod.yml` |
| 14 | `postgres:16.16-alpine` | `sha256:f2f98726820d0342055…` | `PostgreSQL` | `core.yml,prod.yml` |
| 15 | `prom/prometheus:v3.3.0` | `sha256:339ce86a59413be18d0…` | `Apache-2.0` | `prod.yml` |
| 16 | `quay.io/keycloak/keycloak:26.8.2` | `sha256:7e66a96e4739239070a…` | `Apache-2.0` | `core.yml,prod.yml` |
| 17 | `rustfs/rustfs:1.0.6` | `sha256:ee717072290bec9b11a…` | `Apache-2.0` | `prod.yml` |
| 18 | `valkey/valkey:8.1-alpine` | `sha256:9971099af41c36e887a…` | `BSD-3-Clause` | `nocobase.yml,prod.yml` |

## 5. Toàn văn Giấy phép Chuẩn OSI của Các Thư viện npm Đính kèm

Các bản sao văn bản giấy phép mẫu dưới đây được trích trực tiếp từ các gói khóa phiên bản trong `node_modules` của dự án để bảo đảm đầy đủ yêu cầu lưu giữ thông báo bản quyền khi phân phối lại. Toàn văn Apache-2.0 của mã nguồn gốc đặt tại [`LICENSE`](LICENSE).

### MIT
- **SPDX Identifier:** `MIT` (https://spdx.org/licenses/MIT.html)
- **Trích xuất mẫu từ gói khóa phiên bản:** `@dagrejs/dagre@3.1.3`

<details>
<summary>Xem văn bản giấy phép MIT (@dagrejs/dagre@3.1.3)</summary>

```text
Copyright (c) 2012-2014 Chris Pettitt

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

</details>

### ISC
- **SPDX Identifier:** `ISC` (https://spdx.org/licenses/ISC.html)
- **Trích xuất mẫu từ gói khóa phiên bản:** `@mapbox/point-geometry@1.1.0`

<details>
<summary>Xem văn bản giấy phép ISC (@mapbox/point-geometry@1.1.0)</summary>

```text
Copyright (c) 2024, Mapbox

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

</details>

### BSD-2-Clause
- **SPDX Identifier:** `BSD-2-Clause` (https://spdx.org/licenses/BSD-2-Clause.html)
- **Trích xuất mẫu từ gói khóa phiên bản:** `@mapbox/tiny-sdf@2.3.0`

<details>
<summary>Xem văn bản giấy phép BSD-2-Clause (@mapbox/tiny-sdf@2.3.0)</summary>

```text
BSD-2-Clause
Copyright (c) 2016-2024 Mapbox, Inc.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS “AS IS” AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

</details>

### BSD-3-Clause
- **SPDX Identifier:** `BSD-3-Clause` (https://spdx.org/licenses/BSD-3-Clause.html)
- **Trích xuất mẫu từ gói khóa phiên bản:** `fast-uri@4.2.3`

<details>
<summary>Xem văn bản giấy phép BSD-3-Clause (fast-uri@4.2.3)</summary>

```text
Copyright (c) 2011-2021, Gary Court until https://github.com/garycourt/uri-js/commit/a1acf730b4bba3f1097c9f52e7d9d3aba8cdcaae
Copyright (c) 2021-present The Fastify team <https://github.com/fastify/fastify#team>
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:
    * Redistributions of source code must retain the above copyright
      notice, this list of conditions and the following disclaimer.
    * Redistributions in binary form must reproduce the above copyright
      notice, this list of conditions and the following disclaimer in the
      documentation and/or other materials provided with the distribution.
    * The names of any contributors may not be used to endorse or promote
      products derived from this software without specific prior written
      permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDERS AND CONTRIBUTORS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

                                  *   *   *

The complete list of contributors can be found at:
- https://github.com/garycourt/uri-js/graphs/contributors
```

</details>

### MPL-2.0
- **SPDX Identifier:** `MPL-2.0` (https://spdx.org/licenses/MPL-2.0.html)
- **Trích xuất mẫu từ gói khóa phiên bản:** `lightningcss@1.33.0`

<details>
<summary>Xem văn bản giấy phép MPL-2.0 (lightningcss@1.33.0)</summary>

```text
Mozilla Public License Version 2.0
==================================

1. Definitions
--------------

1.1. "Contributor"
means each individual or legal entity that creates, contributes to
the creation of, or owns Covered Software.

1.2. "Contributor Version"
means the combination of the Contributions of others (if any) used
by a Contributor and that particular Contributor's Contribution.

1.3. "Contribution"
means Covered Software of a particular Contributor.

1.4. "Covered Software"
means Source Code Form to which the initial Contributor has attached
the notice in Exhibit A, the Executable Form of such Source Code
Form, and Modifications of such Source Code Form, in each case
including portions thereof.

1.5. "Incompatible With Secondary Licenses"
means

(a) that the initial Contributor has attached the notice described
in Exhibit B to the Covered Software; or

(b) that the Covered Software was made available under the terms of
version 1.1 or earlier of the License, but not also under the
terms of a Secondary License.

1.6. "Executable Form"
means any form of the work other than Source Code Form.

1.7. "Larger Work"
means a work that combines Covered Software with other material, in
a separate file or files, that is not Covered Software.

1.8. "License"
means this document.

1.9. "Licensable"
means having the right to grant, to the maximum extent possible,
whether at the time of the initial grant or subsequently, any and
all of the rights conveyed by this License.

1.10. "Modifications"
means any of the following:

(a) any file in Source Code Form that results from an addition to,
deletion from, or modification of the contents of Covered
Software; or

(b) any new file in Source Code Form that contains any Covered
Software.

1.11. "Patent Claims" of a Contributor
means any patent claim(s), including without limitation, method,
process, and apparatus claims, in any patent Licensable by such
Contributor that would be infringed, but for the grant of the
License, by the making, using, selling, offering for sale, having
made, import, or transfer of either its Contributions or its
Contributor Version.

1.12. "Secondary License"
means either the GNU General Public License, Version 2.0, the GNU
Lesser General Public License, Version 2.1, the GNU Affero General
Public License, Version 3.0, or any later versions of those
licenses.

1.13. "Source Code Form"
means the form of the work preferred for making modifications.

1.14. "You" (or "Your")
means an individual or a legal entity exercising rights under this
License. For legal entities, "You" includes any entity that
controls, is controlled by, or is under common control with You. For
purposes of this definition, "control" means (a) the power, direct
or indirect, to cause the direction or management of such entity,
whether by contract or otherwise, or (b) ownership of more than
fifty percent (50%) of the outstanding shares or beneficial
ownership of such entity.

2. License Grants and Conditions
--------------------------------

2.1. Grants

Each Contributor hereby grants You a world-wide, royalty-free,
non-exclusive license:

(a) under intellectual property rights (other than patent or trademark)
Licensable by such Contributor to use, reproduce, make available,
modify, display, perform, distribute, and otherwise exploit its
Contributions, either on an unmodified basis, with Modifications, or
as part of a Larger Work; and

(b) under Patent Claims of such Contributor to make, use, sell, offer
for sale, have made, import, and otherwise transfer either its
Contributions or its Contributor Version.

2.2. Effective Date

The licenses granted in Section 2.1 with respect to any Contribution
become effective for each Contribution on the date the Contributor first
distributes such Contribution.

2.3. Limitations on Grant Scope

The licenses granted in this Section 2 are the only rights granted under
this License. No additional rights or licenses will be implied from the
distribution or licensing of Covered Software under this License.
Notwithstanding Section 2.1(b) above, no patent license is granted by a
Contributor:

(a) for any code that a Contributor has removed from Covered Software;
or

(b) for infringements caused by: (i) Your and any other third party's
modifications of Covered Software, or (ii) the combination of its
Contributions with other software (except as part of its Contributor
Version); or

(c) under Patent Claims infringed by Covered Software in the absence of
its Contributions.

This License does not grant any rights in the trademarks, service marks,
or logos of any Contributor (except as may be necessary to comply with
the notice requirements in Section 3.4).

2.4. Subsequent Licenses

No Contributor makes additional grants as a result of Your choice to
distribute the Covered Software under a subsequent version of this
License (see Section 10.2) or under the terms of a Secondary License (if
permitted under the terms of Section 3.3).

2.5. Representation

Each Contributor represents that the Contributor believes its
Contributions are its original creation(s) or it has sufficient rights
to grant the rights to its Contributions conveyed by this License.

2.6. Fair Use

This License is not intended to limit any rights You have under
applicable copyright doctrines of fair use, fair dealing, or other
equivalents.

2.7. Conditions

Sections 3.1, 3.2, 3.3, and 3.4 are conditions of the licenses granted
in Section 2.1.

3. Responsibilities
-------------------

3.1. Distribution of Source Form

All distribution of Covered Software in Source Code Form, including any
Modifications that You create or to which You contribute, must be under
the terms of this License. You must inform recipients that the Source
Code Form of the Covered Software is governed by the terms of this
License, and how they can obtain a copy of this License. You may not
attempt to alter or restrict the recipients' rights in the Source Code
Form.

3.2. Distribution of Executable Form

If You distribute Covered Software in Executable Form then:

(a) such Covered Software must also be made available in Source Code
Form, as described in Section 3.1, and You must inform recipients of
the Executable Form how they can obtain a copy of such Source Code
Form by reasonable means in a timely manner, at a charge no more
than the cost of distribution to the recipient; and

(b) You may distribute such Executable Form under the terms of this
License, or sublicense it under different terms, provided that the
license for the Executable Form does not attempt to limit or alter
the recipients' rights in the Source Code Form under this License.

3.3. Distribution of a Larger Work

You may create and distribute a Larger Work under terms of Your choice,
provided that You also comply with the requirements of this License for
the Covered Software. If the Larger Work is a combination of Covered
Software with a work governed by one or more Secondary Licenses, and the
Covered Software is not Incompatible With Secondary Licenses, this
License permits You to additionally distribute such Covered Software
under the terms of such Secondary License(s), so that the recipient of
the Larger Work may, at their option, further distribute the Covered
Software under the terms of either this License or such Secondary
License(s).

3.4. Notices

You may not remove or alter the substance of any license notices
(including copyright notices, patent notices, disclaimers of warranty,
or limitations of liability) contained within the Source Code Form of
the Covered Software, except that You may alter any license notices to
the extent required to remedy known factual inaccuracies.

3.5. Application of Additional Terms

You may choose to offer, and to charge a fee for, warranty, support,
indemnity or liability obligations to one or more recipients of Covered
Software. However, You may do so only on Your own behalf, and not on
behalf of any Contributor. You must make it absolutely clear that any
such warranty, support, indemnity, or liability obligation is offered by
You alone, and You hereby agree to indemnify every Contributor for any
liability incurred by such Contributor as a result of warranty, support,
indemnity or liability terms You offer. You may include additional
disclaimers of warranty and limitations of liability specific to any
jurisdiction.

4. Inability to Comply Due to Statute or Regulation
---------------------------------------------------

If it is impossible for You to comply with any of the terms of this
License with respect to some or all of the Covered Software due to
statute, judicial order, or regulation then You must: (a) comply with
the terms of this License to the maximum extent possible; and (b)
describe the limitations and the code they affect. Such description must
be placed in a text file included with all distributions of the Covered
Software under this License. Except to the extent prohibited by statute
or regulation, such description must be sufficiently detailed for a
recipient of ordinary skill to be able to understand it.

5. Termination
--------------

5.1. The rights granted under this License will terminate automatically
if You fail to comply with any of its terms. However, if You become
compliant, then the rights granted under this License from a particular
Contributor are reinstated (a) provisionally, unless and until such
Contributor explicitly and finally terminates Your grants, and (b) on an
ongoing basis, if such Contributor fails to notify You of the
non-compliance by some reasonable means prior to 60 days after You have
come back into compliance. Moreover, Your grants from a particular
Contributor are reinstated on an ongoing basis if such Contributor
notifies You of the non-compliance by some reasonable means, this is the
first time You have received notice of non-compliance with this License
from such Contributor, and You become compliant prior to 30 days after
Your receipt of the notice.

5.2. If You initiate litigation against any entity by asserting a patent
infringement claim (excluding declaratory judgment actions,
counter-claims, and cross-claims) alleging that a Contributor Version
directly or indirectly infringes any patent, then the rights granted to
You by any and all Contributors for the Covered Software under Section
2.1 of this License shall terminate.

5.3. In the event of termination under Sections 5.1 or 5.2 above, all
end user license agreements (excluding distributors and resellers) which
have been validly granted by You or Your distributors under this License
prior to termination shall survive termination.

************************************************************************
* *
* 6. Disclaimer of Warranty *
* ------------------------- *
* *
* Covered Software is provided under this License on an "as is" *
* basis, without warranty of any kind, either expressed, implied, or *
* statutory, including, without limitation, warranties that the *
* Covered Software is free of defects, merchantable, fit for a *
* particular purpose or non-infringing. The entire risk as to the *
* quality and performance of the Covered Software is with You. *
* Should any Covered Software prove defective in any respect, You *
* (not any Contributor) assume the cost of any necessary servicing, *
* repair, or correction. This disclaimer of warranty constitutes an *
* essential part of this License. No use of any Covered Software is *
* authorized under this License except under this disclaimer. *
* *
************************************************************************

************************************************************************
* *
* 7. Limitation of Liability *
* -------------------------- *
* *
* Under no circumstances and under no legal theory, whether tort *
* (including negligence), contract, or otherwise, shall any *
* Contributor, or anyone who distributes Covered Software as *
* permitted above, be liable to You for any direct, indirect, *
* special, incidental, or consequential damages of any character *
* including, without limitation, damages for lost profits, loss of *
* goodwill, work stoppage, computer failure or malfunction, or any *
* and all other commercial damages or losses, even if such party *
* shall have been informed of the possibility of such damages. This *
* limitation of liability shall not apply to liability for death or *
* personal injury resulting from such party's negligence to the *
* extent applicable law prohibits such limitation. Some *
* jurisdictions do not allow the exclusion or limitation of *
* incidental or consequential damages, so this exclusion and *
* limitation may not apply to You. *
* *
************************************************************************

8. Litigation
-------------

Any litigation relating to this License may be brought only in the
courts of a jurisdiction where the defendant maintains its principal
place of business and such litigation shall be governed by laws of that
jurisdiction, without reference to its conflict-of-law provisions.
Nothing in this Section shall prevent a party's ability to bring
cross-claims or counter-claims.

9. Miscellaneous
----------------

This License represents the complete agreement concerning the subject
matter hereof. If any provision of this License is held to be
unenforceable, such provision shall be reformed only to the extent
necessary to make it enforceable. Any law or regulation which provides
that the language of a contract shall be construed against the drafter
shall not be used to construe this License against a Contributor.

10. Versions of the License
---------------------------

10.1. New Versions

Mozilla Foundation is the license steward. Except as provided in Section
10.3, no one other than the license steward has the right to modify or
publish new versions of this License. Each version will be given a
distinguishing version number.

10.2. Effect of New Versions

You may distribute the Covered Software under the terms of the version
of the License under which You originally received the Covered Software,
or under the terms of any subsequent version published by the license
steward.

10.3. Modified Versions

If you create software not governed by this License, and you want to
create a new license for such software, you may create and use a
modified version of this License if you rename the license and remove
any references to the name of the license steward (except to note that
such modified license differs from this License).

10.4. Distributing Source Code Form that is Incompatible With Secondary
Licenses

If You choose to distribute Source Code Form that is Incompatible With
Secondary Licenses under the terms of this version of the License, the
notice described in Exhibit B of this License must be attached.

Exhibit A - Source Code Form License Notice
-------------------------------------------

This Source Code Form is subject to the terms of the Mozilla Public
License, v. 2.0. If a copy of the MPL was not distributed with this
file, You can obtain one at https://mozilla.org/MPL/2.0/.

If it is not possible or desirable to put the notice in a particular
file, then You may include the notice in a location (such as a LICENSE
file in a relevant directory) where a recipient would be likely to look
for such a notice.

You may add additional accurate notices of copyright ownership.

Exhibit B - "Incompatible With Secondary Licenses" Notice
---------------------------------------------------------

This Source Code Form is "Incompatible With Secondary Licenses", as
defined by the Mozilla Public License, v. 2.0.
```

</details>

## 6. Cách tái tạo & xác minh tự động

```sh
pnpm release:sbom -- --check
node scripts/generate-third-party-licenses.mjs --check
```
