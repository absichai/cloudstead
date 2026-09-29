import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const localBinary = resolve(".data/tools/tofu");
const binary =
  process.env.TERRAFORM_BIN || (existsSync(localBinary) ? localBinary : "tofu");
const available =
  spawnSync(binary, ["version"], { encoding: "utf8", timeout: 10_000 })
    .status === 0;

test(
  "native Terraform-compatible CLI saves, inspects and applies a local-only plan",
  {
    skip: available
      ? false
      : "Install OpenTofu or set TERRAFORM_BIN for the native CLI acceptance check",
    timeout: 60_000,
  },
  () => {
    const directory = mkdtempSync(join(tmpdir(), "cloudstead-native-cli-"));
    try {
      writeFileSync(
        join(directory, "main.tf.json"),
        JSON.stringify({
          resource: {
            terraform_data: {
              smoke: { input: { message: "cloudstead-local-selfcheck" } },
            },
          },
        }),
        { mode: 0o600 },
      );
      writeFileSync(
        join(directory, "cli.conf"),
        "disable_checkpoint = true\n",
        { mode: 0o600 },
      );
      const run = (...args: string[]) => {
        const result = spawnSync(binary, args, {
          cwd: directory,
          timeout: 30_000,
          encoding: "utf8",
          env: {
            PATH: process.env.PATH,
            HOME: directory,
            TF_CLI_CONFIG_FILE: join(directory, "cli.conf"),
            TF_IN_AUTOMATION: "1",
            TF_INPUT: "0",
            TF_WORKSPACE: "default",
            CHECKPOINT_DISABLE: "1",
          },
        });
        assert.equal(
          result.status,
          0,
          `Native ${args[0]} failed: ${result.error?.message ?? result.stderr}`,
        );
        return result.stdout;
      };
      run("init", "-input=false", "-no-color");
      run("validate", "-no-color");
      run("plan", "-input=false", "-no-color", "-out=smoke.tfplan");
      const plan = JSON.parse(run("show", "-json", "smoke.tfplan"));
      assert.deepEqual(plan.resource_changes[0].change.actions, ["create"]);
      assert.equal(plan.resource_changes[0].address, "terraform_data.smoke");
      assert.ok(readFileSync(join(directory, "smoke.tfplan")).length > 0);
      run("apply", "-input=false", "-no-color", "smoke.tfplan");
      const state = JSON.parse(run("show", "-json"));
      assert.equal(
        state.values.root_module.resources[0].values.output.message,
        "cloudstead-local-selfcheck",
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
