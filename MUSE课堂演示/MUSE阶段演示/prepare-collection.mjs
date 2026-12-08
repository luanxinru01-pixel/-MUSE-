// 馆藏接入实验。上游解析器与数据来自 Derek Philip Au 的 https://github.com/derekphilipau/museum-semantic-search
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { readFile, writeFile, mkdtemp, rm, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const demo = path.dirname(fileURLToPath(import.meta.url));
const siblingRepo = path.join(demo, "../museum-semantic-search");
const installedRepo = path.join(demo, "../../museum-semantic-search");
const repo = path.resolve(process.argv[2] || (existsSync(path.join(siblingRepo, "package.json")) ? siblingRepo : installedRepo));
const requireRepo = createRequire(path.join(repo, "package.json"));
const esbuild = requireRepo("esbuild");
const tmp = await mkdtemp(path.join(tmpdir(), "muse-met-parser-"));
const dataDir = path.join(repo, "data/met");
try {
  const output = path.join(tmp, "parser.cjs");
  await esbuild.build({
    entryPoints: [path.join(repo, "scripts/lib/parsers/met-parser.ts")],
    outfile: output, bundle: true, platform: "node", format: "cjs", logLevel: "silent"
  });
  const { MetParser } = requireRepo(output); // 从下载仓库编译出的解析器，下行直接调用它读取 The Met 的 CSV。
  const parsed = await new MetParser().parseFile(path.join(dataDir, "MetPaintingsWithImages.csv"));
  const descriptions = new Map();
  const lines = await readFile(path.join(dataDir, "descriptions/gemini_2_5_flash/edited_descriptions.jsonl"), "utf8");
  for (const line of lines.split(/\r?\n/)) {
    if (line.trim()) {
      const item = JSON.parse(line);
      descriptions.set(item.artwork_id, item.alt_text || "");
    }
  }
  // MUSE 的接入代码用同一个馆方编号配对画作与预生成的描述，再写出演示页可检索的本地目录。
  const records = parsed.filter(w => w.isPublicDomain).map(w => ({
    id: w.id, title: w.title, artist: w.artist, date: w.date, medium: w.medium,
    source: "https://www.metmuseum.org/art/collection/search/" + w.collectionId,
    description: descriptions.get(w.id) || ""
  }));
  const dest = path.join(demo, "data", "catalogue.json.gz");
  const part = dest + "." + process.pid;
  await writeFile(part, gzipSync(JSON.stringify(records)));
  await rename(part, dest);
  console.log("已准备 " + records.length + " 条公开馆藏记录");
} finally {
  await rm(tmp, { recursive: true, force: true });
}
