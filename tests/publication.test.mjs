import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

function git(...args) {
  const executable = process.platform === "darwin" ? "/usr/bin/git" : "git";
  return execFileSync(executable, args, { encoding: "utf8" }).trim();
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

test("ningún archivo registrado contradice la política de publicación", () => {
  assert.equal(
    git(
      "ls-files",
      "--cached",
      "--ignored",
      "--exclude-per-directory=.gitignore",
    ),
    "",
  );
});
