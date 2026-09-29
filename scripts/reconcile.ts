import { parseArgs } from "node:util";
import { settings } from "../server/config.js";
import { Store, id } from "../server/store.js";
import type { Run } from "../server/contracts.js";
import { z } from "zod";
const { values } = parseArgs({
  options: {
    run: { type: "string" },
    note: { type: "string" },
    "confirm-inspected": { type: "boolean" },
  },
});
const runId = z.string().uuid().parse(values.run);
if (
  !values["confirm-inspected"] ||
  !values.note ||
  values.note.trim().length < 20
)
  throw new Error(
    "Stop Cloudstead and inspect Azure Activity Log and local state first. Provide --confirm-inspected --note with the concrete reconciliation evidence (20+ characters). This does not repair infrastructure.",
  );
const config = settings();
const store = new Store(config.dataDir, config.encryptionKey);
const owner = id();
try {
  store.assertMode(config.demo ? "sandbox" : "live");
  store.claimLease(owner);
  store.transaction(() => {
    const run = store.require<Run>("runs", runId);
    if (run.status !== "uncertain")
      throw new Error("Only uncertain runs can be reconciled.");
    store.updateRun(run, {
      status: "failed",
      error:
        "Manually reconciled. Generate and review a fresh plan before any further changes.",
      summary:
        "Operator inspected the cloud and state and unlocked the workspace.",
    });
    store.unlock(run.id);
    store.audit(
      "local-operator",
      "run.reconciled",
      run.id,
      values.note!.trim().slice(0, 1000),
    );
  });
  console.log(
    "Run unlocked. A fresh plan and approval are required; nothing was retried.",
  );
} finally {
  store.releaseLease(owner);
  store.close();
}
