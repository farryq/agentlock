import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildLockfile, verifyAgainstLockfile } from "../src/lock.js";

describe("agentlock v0.3.0 --ignore-area", () => {
  it("excludes ignored areas during build and verify", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentlock-v030-"));
    try {
      fs.writeFileSync(path.join(dir, "CLAUDE.md"), "# Rules\nStay safe.\n", "utf8");
      fs.writeFileSync(path.join(dir, "tools-schema.json"), JSON.stringify({ type: "object" }), "utf8");

      const fullLock = buildLockfile(dir);
      expect(Object.keys(fullLock.entries)).toEqual(["CLAUDE.md", "tools-schema.json"]);

      const filteredLock = buildLockfile(dir, { ignoreAreas: ["schemas"] });
      expect(Object.keys(filteredLock.entries)).toEqual(["CLAUDE.md"]);

      // Mutate tools-schema.json — verify with ignoreAreas:["schemas"] still passes
      fs.writeFileSync(path.join(dir, "tools-schema.json"), JSON.stringify({ type: "object", additionalProperties: false }), "utf8");
      const res = verifyAgainstLockfile(dir, fullLock, { ignoreAreas: ["schemas"] });
      expect(res.valid).toBe(true);
      expect(res.drift).toHaveLength(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
