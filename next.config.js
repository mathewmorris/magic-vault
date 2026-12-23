/**
 * Run `build` or `dev` with `SKIP_ENV_VALIDATION` to skip env validation. This is especially useful
 * for Docker builds.
 */
// await import("./src/env");

const path = require("path");

// Which deploy this is, baked into the page and the server alike, so the
// update notice can tell when a newer deploy is live (src/utils/buildId.ts).
const buildId = (process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? "").trim();

/** @type {import("next").NextConfig} */
const config = {
  reactStrictMode: true,
  env: { NEXT_PUBLIC_BUILD_ID: buildId },
  // The browser check in CI (e2e/scan.spec.ts) maps stuck stacks back to source.
  productionBrowserSourceMaps: process.env.E2E_SOURCE_MAPS === "1",
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'cards.scryfall.io',
      },
    ],
  },
  webpack: (config, { isServer, webpack }) => {
    if (!isServer) {
      // OpenCV.js (card edge detection) has a Node code path that requires
      // fs, path and crypto. It never runs in the browser, so leave those out
      // rather than bundling Next's ~325 kB crypto polyfill with it.
      config.plugins.push(
        new webpack.IgnorePlugin({
          resourceRegExp: /^(fs|path|crypto)$/,
          contextRegExp: /@techstark[\\/]opencv-js/,
        }),
      );
      // Use the ONNX Runtime build that loads its .wasm and glue script from
      // env.wasm.wasmPaths (jsDelivr, see src/utils/recognition/browser/ort.ts)
      // instead of the default one that makes webpack emit a ~30 MB .wasm.
      config.resolve.alias = {
        ...config.resolve.alias,
        "onnxruntime-web$": path.join(path.dirname(require.resolve("onnxruntime-web")), "ort.min.mjs"),
        // The WASM-only build iPhones load (no WebGPU, half the .wasm).
        "onnxruntime-web/wasm$": path.join(path.dirname(require.resolve("onnxruntime-web")), "ort.wasm.min.mjs"),
      };
    }
    return config;
  },
};

module.exports = config;

