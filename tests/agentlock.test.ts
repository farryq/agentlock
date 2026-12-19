import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildLockfile, verifyAgainstLockfile } from "../src/index.js";

describe("agentlock v0.1.0", () => {
  it("pins SHA-256 hashes (CRLF-normalized) and detects modified, added, and removed assets", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agentlock-test-"));
    try {
      fs.writeFileSync(path.join(tmp, "CLAUDE.md"), "# Rules\nKeep edits minimal.\n", "utf8");
      fs.writeFileSync(path.join(tmp, "mcp.json"), JSON.stringify({ mcpServers: { docs: {} } }), "utf8");

      const lock = buildLockfile(tmp);
      expect(Object.keys(lock.entries)).toEqual(["CLAUDE.md", "mcp.json"]);

      // CRLF should NOT cause false drift
      fs.writeFileSync(path.join(tmp, "CLAUDE.md"), "# Rules\r\nKeep edits minimal.\r\n", "utf8");
      expect(verifyAgainstLockfile(tmp, lock).valid).toBe(true);

      // Tamper CLAUDE.md, remove mcp.json, add tool.schema.json
      fs.writeFileSync(path.join(tmp, "CLAUDE.md"), "# Rules\nTampered instruction!\n", "utf8");
      fs.rmSync(path.join(tmp, "mcp.json"));
      fs.writeFileSync(path.join(tmp, "tool.schema.json"), JSON.stringify({ type: "object" }), "utf8");

      const res = verifyAgainstLockfile(tmp, lock);
      expect(res.valid).toBe(false);
      expect(res.drift.find((d) => d.path === "CLAUDE.md")?.status).toBe("modified");
      expect(res.drift.find((d) => d.path === "mcp.json")?.status).toBe("removed");
      expect(res.drift.find((d) => d.path === "tool.schema.json")?.status).toBe("added");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
