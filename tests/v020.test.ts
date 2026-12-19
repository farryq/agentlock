import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildLockfile, renderVerifyMarkdown, verifyAgainstLockfile } from "../src/index.js";

describe("agentlock v0.2.0 — --allow-added & Markdown PR report", () => {
  it("supports --allow-added while still blocking modifications and renders Markdown table", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agentlock-v020-"));
    try {
      fs.writeFileSync(path.join(tmp, "CLAUDE.md"), "# Safe\n", "utf8");
      const lock = buildLockfile(tmp);

      fs.writeFileSync(path.join(tmp, "prompts.md"), "# New prompt\n", "utf8");
      const addedRes = verifyAgainstLockfile(tmp, lock, { allowAdded: true });
      expect(addedRes.valid).toBe(true);
      expect(addedRes.drift).toHaveLength(1);
      expect(addedRes.drift[0].status).toBe("added");

      const md = renderVerifyMarkdown(addedRes);
      expect(md).toContain("### 🔐 agentlock Verification");
      expect(md).toContain("`prompts.md`");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
