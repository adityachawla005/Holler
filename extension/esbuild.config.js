const esbuild = require("esbuild");
const watch = process.argv.includes("--watch");

const shared = {
  bundle: true,
  sourcemap: watch ? "inline" : false,
  minify: !watch,
  target: "chrome120",
};

const entryPoints = [
  { in: "src/background/service-worker.ts", out: "dist/service-worker" },
  { in: "src/content/meet-detector.ts", out: "dist/meet-detector" },
  { in: "src/popup/popup.ts", out: "dist/popup" },
  // worklet runs in AudioWorkletGlobalScope — must be a separate bundle, no DOM
  { in: "src/audio/worklet-processor.ts", out: "dist/worklet-processor" },
];

async function build() {
  const ctxs = await Promise.all(
    entryPoints.map(({ in: entry, out }) =>
      esbuild.context({
        ...shared,
        entryPoints: [entry],
        outfile: `${out}.js`,
        // worklet has no window/document globals
        ...(entry.includes("worklet") ? { platform: "browser", globalName: undefined } : {}),
      })
    )
  );

  if (watch) {
    await Promise.all(ctxs.map((ctx) => ctx.watch()));
    console.log("Watching for changes...");
  } else {
    await Promise.all(ctxs.map((ctx) => ctx.rebuild().then(() => ctx.dispose())));
    console.log("Extension built.");
  }
}

build().catch((e) => {
  console.error(e);
  process.exit(1);
});
