import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type LockArea = "rules" | "prompts" | "mcp" | "schemas";

export interface LockedEntry {
  sha256: string;
  area: LockArea;
  bytes: number;
  tokens: number;
}

export interface AgentLockfile {
  version: 1;
  algorithm: "sha256";
  generatedAt: string;
  entries: Record<string, LockedEntry>;
}

export interface LockDriftItem {
  path: string;
  status: "modified" | "added" | "removed";
  area: LockArea;
  expectedSha?: string;
  actualSha?: string;
  expectedTokens: number;
  actualTokens: number;
}

export interface VerifyResult {
  valid: boolean;
  checkedCount: number;
  drift: LockDriftItem[];
}

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".next", "coverage", ".venv", "__pycache__"]);

function classifyArea(relPath: string): LockArea | null {
  const lower = relPath.toLowerCase();
  const base = path.basename(lower);

  if (
    base === "mcp.json" ||
    base === ".mcp.json" ||
    base === "claude_desktop_config.json" ||
    base === "mcp.config.json"
  ) {
    return "mcp";
  }

  if (
    base === "claude.md" ||
    base === "agents.md" ||
    base === ".cursorrules" ||
    base === "skill.md" ||
    base === "copilot-instructions.md"
  ) {
    return "rules";
  }

  if (
    base.endsWith(".prompt") ||
    (lower.includes("prompt") && (base.endsWith(".md") || base.endsWith(".txt")))
  ) {
    return "prompts";
  }

  if (base.endsWith(".json") && (base.includes("schema") || base.includes("tools"))) {
    return "schemas";
  }

  return null;
}

function sha256Hex(content: string): string {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex");
}

function estimateTokens(content: string): number {
  return content.length === 0 ? 0 : Math.ceil(content.length / 3.8);
}

function walkFiles(dir: string, out: string[] = [], limit = 2000): string[] {
  if (out.length >= limit) return out;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    if (out.length >= limit) break;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (!SKIP_DIRS.has(ent.name)) walkFiles(full, out, limit);
    } else if (ent.isFile()) {
      out.push(full);
    }
  }
  return out;
}

export function buildLockfile(rootDir: string, options: { ignoreAreas?: LockArea[] } = {}): AgentLockfile {
  const absRoot = path.resolve(rootDir);
  const files = walkFiles(absRoot);
  const entries: Record<string, LockedEntry> = {};
  const ignored = new Set<LockArea>(options.ignoreAreas ?? []);

  for (const full of files) {
    const rel = path.relative(absRoot, full).replace(/\\/g, "/");
    if (rel === "agent.lock.json") continue;
    const area = classifyArea(rel);
    if (!area || ignored.has(area)) continue;
    try {
      const stat = fs.statSync(full);
      if (stat.size > 1024 * 1024) continue;
      // Normalize CRLF -> LF so lockfiles remain stable across macOS/Linux/Windows
      const normalized = fs.readFileSync(full, "utf8").replace(/\r\n/g, "\n");
      entries[rel] = {
        sha256: sha256Hex(normalized),
        area,
        bytes: Buffer.byteLength(normalized, "utf8"),
        tokens: estimateTokens(normalized),
      };
    } catch {
      // skip unreadable
    }
  }

  const sortedEntries: Record<string, LockedEntry> = {};
  for (const key of Object.keys(entries).sort()) {
    sortedEntries[key] = entries[key];
  }

  return {
    version: 1,
    algorithm: "sha256",
    generatedAt: new Date().toISOString(),
    entries: sortedEntries,
  };
}

export function verifyAgainstLockfile(
  rootDir: string,
  lockfile: AgentLockfile,
  options: { allowAdded?: boolean; ignoreAreas?: LockArea[] } = {}
): VerifyResult {
  const ignored = new Set<LockArea>(options.ignoreAreas ?? []);
  const current = buildLockfile(rootDir, { ignoreAreas: options.ignoreAreas }).entries;
  const expected: Record<string, LockedEntry> = {};
  for (const [k, v] of Object.entries(lockfile.entries)) {
    if (!ignored.has(v.area)) expected[k] = v;
  }
  const allKeys = [...new Set([...Object.keys(expected), ...Object.keys(current)])].sort();
  const drift: LockDriftItem[] = [];

  for (const key of allKeys) {
    const e = expected[key];
    const c = current[key];
    if (e && !c) {
      drift.push({
        path: key,
        status: "removed",
        area: e.area,
        expectedSha: e.sha256,
        expectedTokens: e.tokens,
        actualTokens: 0,
      });
    } else if (!e && c) {
      drift.push({
        path: key,
        status: "added",
        area: c.area,
        actualSha: c.sha256,
        expectedTokens: 0,
        actualTokens: c.tokens,
      });
    } else if (e && c && e.sha256 !== c.sha256) {
      drift.push({
        path: key,
        status: "modified",
        area: c.area,
        expectedSha: e.sha256,
        actualSha: c.sha256,
        expectedTokens: e.tokens,
        actualTokens: c.tokens,
      });
    }
  }

  const blocking = options.allowAdded ? drift.filter((d) => d.status !== "added") : drift;
  return {
    valid: blocking.length === 0,
    checkedCount: allKeys.length,
    drift,
  };
}

export function renderVerifyResult(res: VerifyResult): string {
  if (res.valid) {
    return `agentlock verify — PASS | ${res.checkedCount} AI agent asset(s) match agent.lock.json (0 drift)`;
  }
  const lines = [
    `agentlock verify — FAIL | ${res.drift.length} drift item(s) detected across ${res.checkedCount} asset(s)`,
    "",
  ];
  for (const d of res.drift) {
    const delta = d.actualTokens - d.expectedTokens;
    const sign = delta >= 0 ? "+" : "";
    if (d.status === "modified") {
      lines.push(`  [MODIFIED] ${d.path} (${d.area}) — hash ${d.expectedSha?.slice(0, 12)} -> ${d.actualSha?.slice(0, 12)} (${sign}${delta} tok)`);
    } else if (d.status === "added") {
      lines.push(`  [ADDED   ] ${d.path} (${d.area}) — untracked asset (${d.actualTokens} tok)`);
    } else {
      lines.push(`  [REMOVED ] ${d.path} (${d.area}) — missing locked asset (was ${d.expectedTokens} tok)`);
    }
  }
  lines.push("", "  Run `npx @farryq/agentlock init` after reviewing changes to update agent.lock.json.");
  return lines.join("\n");
}

export function renderVerifyMarkdown(res: VerifyResult): string {
  if (res.valid && res.drift.length === 0) {
    return `### 🔐 agentlock Verification — PASS\n\nAll **${res.checkedCount}** locked AI agent assets match \`agent.lock.json\` (0 drift).`;
  }
  const status = res.valid ? "PASS (warnings)" : "FAIL";
  const lines = [
    `### 🔐 agentlock Verification — ${status}`,
    "",
    `| Status | Asset | Area | Token Delta | Hash Change |`,
    `| :--- | :--- | :--- | ---: | :--- |`,
  ];
  for (const d of res.drift) {
    const delta = d.actualTokens - d.expectedTokens;
    const sign = delta >= 0 ? "+" : "";
    const hash =
      d.status === "modified"
        ? `\`${d.expectedSha?.slice(0, 8)}\` → \`${d.actualSha?.slice(0, 8)}\``
        : d.status === "added"
          ? `\`${d.actualSha?.slice(0, 8)}\``
          : `\`${d.expectedSha?.slice(0, 8)}\` (removed)`;
    lines.push(`| \`${d.status}\` | \`${d.path}\` | \`${d.area}\` | ${sign}${delta} | ${hash} |`);
  }
  return lines.join("\n");
}
