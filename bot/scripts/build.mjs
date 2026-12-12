// Сборка бота в один файл на esbuild. Бот переиспользует код сайта (src/data, src/lib/ai),
// поэтому при сборке подставляется псевдоним «@» → src, а зависимости вшиваются внутрь.
//
//   npm run bot:build   — собрать
//   npm run bot         — собрать и запустить
//
// Для проверки без Telegram собирается ещё и harness (перехватчик API) и sim (прогон сценария).

import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SRC = path.join(ROOT, "bot", "src");

await build({
  entryPoints: {
    bot: path.join(SRC, "index.ts"),
    harness: path.join(SRC, "harness.ts"),
    sim: path.join(SRC, "dev", "simulate.ts"),
  },
  outdir: path.join(ROOT, "bot", "dist"),
  outExtension: { ".js": ".cjs" },
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  // Псевдоним путей сайта: те же импорты, что в Next.js.
  alias: { "@": path.join(ROOT, "src") },
  // sharp — нативный модуль, его нельзя вшить в сборку; боту он и не нужен в работе.
  external: ["sharp"],
  logLevel: "warning",
  legalComments: "none",
  banner: { js: "/* «Нежное Таро» — телеграм-бот. Собрано esbuild из bot/src. */" },
});

console.log("Собрано: bot/dist/bot.cjs, bot/dist/harness.cjs, bot/dist/sim.cjs");
