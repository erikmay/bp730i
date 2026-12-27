import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, globSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith("--")) ?? join(homedir(), "re-bp730i");
const withGhidra = args.includes("--ghidra");
const withIlspy = args.includes("--ilspy");

function run(command: string, commandArgs: string[], options: { cwd?: string; quiet?: boolean } = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, {
      cwd: options.cwd,
      stdio: options.quiet ? "ignore" : "inherit",
    });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`Command failed (${code ?? signal}): ${command} ${commandArgs.join(" ")}`));
    });
  });
}

const DOWNLOADS = [
  {
    dir: "dl",
    url: "https://download.labelident.com/treiber/labelident/Generic_BP_v2023.2.exe",
    sha256: "d5508861e08fb748a4791049c90d8b3e5bbf570c8da42b205ae965c9605c8772",
  },
  {
    // Current "Etikettensoftware GoLabel" link on https://www.labelident.com/bp730.html.
    // The older download.labelident.com/.../GoLabel_II_V2.1.2_BP.zip URL returns HTTP 403.
    dir: "dl-golabel-li",
    url: "https://cdn.labelident.com/downloads/b20a4ffa-22ce-4cba-85d8-4b36048b52b0.zip",
    sha256: "a08d5b3920fea0640ef885ef2511297dfd0364987beae8aa2ecbf56e780c4067",
  },
  {
    dir: "dl",
    url: "https://cdn.labelident.com/downloads/51fc1237-b213-4040-84df-1a2f28b02fb2.pdf",
    sha256: "9008243491091d1679d2aa6c312ced01e4731f9fafd2a6ffe8907c493ea22522",
  },
  {
    dir: "dl",
    url: "https://cdn.labelident.com/media/productattach/l/a/labelident_bp730_bp730i_datasheet_en.pdf",
    sha256: "fe5f181da958c62e6ff548a9a46f48f82b7146a80ba0d7e05f1000ae28dc7602",
  },
  {
    // EZPL Programmer's Manual Rev. O.4 on a Godex distributor site.
    dir: "dl-ezpl",
    url: "https://godex.com.ua/components/com_jshopping/files/demo_products/EZPL_O.4_EN.pdf",
    sha256: "31d243c21311f98b30efa6b035903f282f0db68680df5e288dc2971a236ec90c",
  },
  {
    // RT730i user manual (German), linked from the support PDF.
    dir: "dl-rt730i-manual",
    url: "https://godex.s3-accelerate.amazonaws.com/NeNyR89wscbEmWS0s6VG1g.preview?v01",
    sha256: "f9dcfaa4f076431e238096c9d6e6a0ce80cd276060b3b29ca5a06daead2d071d",
  },
];

async function fetchChecked(d: (typeof DOWNLOADS)[number]): Promise<string> {
  const path = join(root, d.dir, new URL(d.url).pathname.split("/").pop()!);
  if (!existsSync(path)) {
    console.log(`download ${d.url}`);
    const res = await fetch(d.url);
    if (!res.ok) throw new Error(`${d.url}: HTTP ${res.status}`);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, Buffer.from(await res.arrayBuffer()));
  }
  const hash = createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
  if (hash !== d.sha256) throw new Error(`${path}: SHA-256 ${hash}, expected ${d.sha256}`);
  return path;
}

const [driverExe, golabelZip] = await Promise.all(DOWNLOADS.map(fetchChecked));
const drv = join(root, "drv");

await run("7z", ["x", "-y", `-o${join(drv, "exe")}`, driverExe!], { quiet: true });
for (const cab of globSync("x64/*.cab", { cwd: join(drv, "exe") })) {
  const name = cab.slice(4, -4);
  await run("cabextract", ["-q", "-d", join(drv, "cab", name), join(drv, "exe", cab)]);
}
for (const ddz of globSync("**/*.ddz", { cwd: join(drv, "exe") })) {
  const name = basename(ddz, ".ddz");
  await run("7z", ["x", "-y", `-o${join(drv, "ddz", name)}`, join(drv, "exe", ddz)], { quiet: true });
}

const gl = join(root, "golabel");
await run("7z", ["x", "-y", `-o${join(gl, "zip")}`, golabelZip!], { quiet: true });
await mkdir(join(gl, "msi"), { recursive: true });
await run("msiextract", ["../zip/Setup.msi"], { cwd: join(gl, "msi"), quiet: true });
console.log(`Unpacked to ${drv} and ${gl}`);

if (withIlspy) {
  const ilspy = process.env.ILSPYCMD ?? "ilspycmd";
  for (const assembly of [
    "GoLabel.exe",
    "QLabelSDK.dll",
    "QlabelDlg.dll",
    "GlobalInfo.dll",
    "WiFiTool.exe",
    "LibBLE.dll",
  ]) {
    console.log(`decompile ${assembly}`);
    await run(ilspy, ["-p", "-o", join(gl, "decomp", assembly.replace(/\.\w+$/, "")), join(gl, "msi", assembly)], {
      quiet: true,
    });
  }
}

if (withGhidra) {
  const ghidra = process.env.GHIDRA_HOME;
  if (!ghidra) throw new Error("Set GHIDRA_HOME to the unpacked Ghidra directory.");
  const scripts = join(import.meta.dirname, "ghidra");
  const modules = [
    "xg#gdx_2023.4.1.0/Seagull_PrintModule_GDX.dll",
    "xg#gdx_2023.4.1.0/Seagull_ConfigModule_GDX.dll",
    "xg#zpl_2023.4.1.0/Seagull_PrintModule_ZPL.dll",
    "xg#zpl_2023.4.1.0/Seagull_ConfigModule_ZPL.dll",
  ];
  for (const m of modules) {
    const out = join(root, "work", "decomp", `${m.split("/")[1]!.replace(".dll", "")}.c`);
    await mkdir(join(root, "work", "decomp"), { recursive: true });
    await mkdir(join(root, "work", "ghidra_proj"), { recursive: true });
    console.log(`decompile ${m}`);
    await run(
      join(ghidra, "support", "analyzeHeadless"),
      [
        join(root, "work", "ghidra_proj"),
        "bp730i",
        "-import",
        join(drv, "cab", m),
        "-overwrite",
        "-scriptPath",
        scripts,
        "-postScript",
        "DecompAll.java",
        out,
      ],
      { quiet: true },
    );
  }
}
