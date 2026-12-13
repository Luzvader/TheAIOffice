import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const executable = process.platform === "darwin" ? "/usr/bin/git" : "git";
const archive = !existsSync(".git");
const options = [];
if (archive) {
  // Un ZIP no tiene índice. Leer su .gitignore sin inicializar el directorio
  // extraído ni consultar el índice de un repositorio que lo contenga.
  const dir = mkdtempSync(join(tmpdir(), "office-policy-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync(executable, ["init", "--quiet", "--bare", dir]);
  options.push("--git-dir", dir, "--work-tree", process.cwd());
}

function git(...args) {
  return execFileSync(executable, [...options, ...args], {
    encoding: "utf8",
  }).trim();
}

test("la lista de publicación excluye información privada en cualquier carpeta", () => {
  for (const path of [
    ".env.production",
    "AGENTS.md",
    "docs/plan.md",
    ".local/notes.txt",
    "secrets/keys.json",
    "src/credentials.ts",
    "src/debug.ts",
    "examples/real.json",
    "tests/session.db",
    ".github/workflows/local.yml",
    ".codex/config.toml",
    "coverage/report.html",
    "dump.enc",
  ]) {
    assert.equal(git("check-ignore", "--no-index", path), path);
  }
});

test("la distribución respeta la lista de publicación", () => {
  assert.equal(
    git(
      "ls-files",
      archive ? "--others" : "--cached",
      "--ignored",
      "--exclude-per-directory=.gitignore",
      ...(archive ? ["--", ":!node_modules", ":!dist", ":!coverage"] : []),
    ),
    "",
  );
});
