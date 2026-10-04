import { test, expect } from "@playwright/test";

test("sandbox customer workflow and responsive dashboard", async ({ page }) => {
  const errors: string[] = [];
  const sandboxName = `Browser QA ${Date.now()}`;
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Explore the sandbox" }).click();
  await expect(
    page.getByRole("heading", { name: "Your cloud has a crew." }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Agent network" }),
  ).toBeVisible();
  for (const name of ["Solution architect", "DevOps reviewer"]) {
    await page
      .getByRole("button", { name: `${name}: View activity`, exact: true })
      .click();
    await expect(
      page.getByRole("dialog", { name: `${name} · Agent activity` }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await page
    .getByRole("button", { name: "Cloud scout: View activity", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Latest cloud assessment" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", {
      name: "Cloudstead Core: Mission control",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Cloudstead Core", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Create a web app Turn/ })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Create a web app", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  const coreButton = page.getByRole("button", {
    name: "Cloudstead Core: Mission control",
    exact: true,
  });
  await coreButton.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("dialog", { name: "Cloudstead Core", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(coreButton).toBeFocused();
  for (const name of ["Provisioner", "Terraform operator", "Watch agent"]) {
    await page
      .getByRole("button", { name: `${name}: View activity`, exact: true })
      .click();
    await expect(
      page.getByRole("dialog", {
        name: `${name} · Agent activity`,
        exact: true,
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: /^Audit events/ }).click();
    await expect(
      page.getByText(
        "Related events from the workspace’s latest 500 audit records.",
      ),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await page
    .getByRole("button", {
      name: "Terraform operator: View activity",
      exact: true,
    })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Provision private storage: stnorthstarlogs/ })
    .click();
  await expect(
    page.getByRole("dialog", {
      name: "Provision private storage: stnorthstarlogs",
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Connections", exact: true }).click();
  await page.getByRole("button", { name: "Add sandbox" }).click();
  await page.getByLabel("Connection name").fill(sandboxName);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Latest cloud assessment" }),
  ).toBeVisible();
  await expect(
    page.getByText("Assessment captured:", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("heading", { name: sandboxName })).toBeVisible();
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: "New request", exact: true }).click();
  await page
    .getByRole("button", { name: "Create resource group", exact: true })
    .click();
  await page.getByLabel("Blueprint", { exact: true }).selectOption("storage");
  await page
    .getByLabel("Resource name", { exact: true })
    .fill("browserqastorage");
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Approve and apply" }),
  ).toBeVisible();
  await expect(page.getByText("Saved plan SHA-256")).toBeVisible();
  await page.getByRole("button", { name: "Approve and apply" }).click();
  await page.getByRole("button", { name: "Confirm and apply" }).click();
  await expect(
    page.getByRole("dialog").getByText("Completed", { exact: true }),
  ).toBeVisible({ timeout: 20000 });
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("link", { name: "Resources", exact: true }).click();
  await page.getByRole("button", { name: "Sync inventory" }).click();
  await expect(
    page.getByRole("button", { name: "browserqastorage", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "browserqastorage", exact: true })
    .click();
  await expect(
    page.getByRole("dialog").getByText("Resource ID", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: "New request", exact: true }).click();
  await page
    .getByRole("button", { name: "Create resource group", exact: true })
    .click();
  await page.getByLabel("Blueprint", { exact: true }).selectOption("network");
  await page
    .getByLabel("Resource name", { exact: true })
    .fill("browser-qa-vnet");
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(
    page.getByRole("button", { name: "Approve and apply" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Approve and apply" }).click();
  await page.getByRole("button", { name: "Confirm and apply" }).click();
  await expect(
    page.getByRole("dialog").getByText("Completed", { exact: true }),
  ).toBeVisible({ timeout: 20000 });
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("link", { name: "Monitoring", exact: true }).click();
  await page.getByRole("button", { name: "Add monitor" }).click();
  await page.getByLabel("Monitor name").fill("Checkout availability");
  const appOption = await page
    .locator("#app-resources option")
    .first()
    .getAttribute("value");
  expect(appOption).toBeTruthy();
  await page.getByLabel("Resource ID", { exact: true }).fill(appOption!);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(
    page
      .getByRole("alert")
      .getByText("This App Service already has a monitor."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .locator(".monitor-row")
    .filter({ hasText: sandboxName })
    .first()
    .getByRole("button", { name: "Simulate incident" })
    .click();
  await expect(
    page.getByRole("button", { name: "Propose restart" }).last(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Propose restart" }).last().click();
  await expect(
    page.getByRole("button", { name: "Approve and apply" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Approve and apply" }).click();
  await page.getByRole("button", { name: "Confirm and apply" }).click();
  await expect(
    page.getByRole("dialog").getByText("Completed", { exact: true }),
  ).toBeVisible({ timeout: 20000 });
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("link", { name: /^Terraform runs/ }).click();
  await page
    .getByRole("button", {
      name: "Provision private storage: stnorthstarlogs",
      exact: true,
    })
    .click();
  await page.getByRole("button", { name: "Reject plan" }).click();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "New Terraform run" }).click();
  await expect(
    page.getByLabel("Terraform JSON", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("dialog")
    .getByLabel("Connection", { exact: true })
    .selectOption({ label: "Northstar sandbox · Azure · Simulated sandbox" });
  await page.getByLabel("Run title").fill("Imported private storage");
  await page.getByLabel("Terraform JSON", { exact: true }).fill(
    JSON.stringify({
      resource: {
        azurerm_storage_account: {
          qa: {
            name: "browserqastorage",
            resource_group_name: "rg-northstar-sandbox",
            location: "westeurope",
            account_tier: "Standard",
            account_replication_type: "LRS",
            https_traffic_only_enabled: true,
            public_network_access_enabled: false,
            allow_nested_items_to_be_public: false,
            min_tls_version: "TLS1_2",
            shared_access_key_enabled: false,
          },
        },
      },
    }),
  );
  await page.getByRole("button", { name: "Create plan", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reject plan" })).toBeVisible();
  await page.getByRole("button", { name: "Reject plan" }).click();
  await expect(
    page.getByRole("dialog").getByText("Rejected", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("link", { name: "Audit", exact: true }).click();
  await page.getByLabel("Search audit events").fill("approved");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  expect((await download).suggestedFilename()).toContain("cloudstead-audit-");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Workspace access" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add user", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Email address")
    .fill("browser-viewer@example.test");
  await page
    .getByRole("dialog")
    .getByLabel("Password", { exact: true })
    .fill("Disposable-QA-Only-1234!");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Add user", exact: true })
    .click();
  await expect(
    page.getByText("browser-viewer@example.test", { exact: true }),
  ).toBeVisible();
  await page
    .locator(".user-row")
    .filter({ hasText: "browser-viewer@example.test" })
    .getByRole("button", { name: "Revoke access" })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Revoke access" })
    .click();
  await expect(
    page
      .locator(".user-row")
      .filter({ hasText: "browser-viewer@example.test" }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Agents", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Provisioner", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Home", exact: true }).click();
  if (
    await page.getByRole("button", { name: "Dismiss notification" }).isVisible()
  )
    await page.getByRole("button", { name: "Dismiss notification" }).click();
  await page.screenshot({
    path: "docs/design/overview-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("button", { name: "Open navigation" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  for (const button of await page
    .locator(".network-agent, .network-core")
    .all()) {
    await button.click({ trial: true });
  }
  const coreBox = await page.locator(".network-core").boundingBox();
  const canvasBox = await page.locator(".network-canvas").boundingBox();
  expect(
    Math.abs(
      coreBox!.x + coreBox!.width / 2 - canvasBox!.x - canvasBox!.width / 2,
    ),
  ).toBeLessThan(2);
  expect(
    Math.abs(
      coreBox!.y + coreBox!.height / 2 - canvasBox!.y - canvasBox!.height / 2,
    ),
  ).toBeLessThan(2);
  await page.screenshot({
    path: "docs/design/overview-mobile.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Watch agent: View activity", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Monitoring/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /^Runs/ }).click();
  await page.screenshot({
    path: "docs/design/agent-activity-mobile.png",
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Connections", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Connections", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("guided audit, web app mission, Terraform review and exports", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Explore the sandbox" }).click();
  await page.getByRole("link", { name: "Connections", exact: true }).click();
  await page.getByRole("button", { name: "Add sandbox" }).click();
  await page.getByLabel("Connection name").fill("Mission acceptance sandbox");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const assessment = page.getByRole("dialog", {
    name: "Latest cloud assessment",
  });
  await expect(assessment).toBeVisible();
  await expect(
    assessment.getByText(
      "Sandbox assessment · simulated configuration evidence",
    ),
  ).toBeVisible();
  await expect(
    assessment.getByText("Assessment captured:", { exact: false }),
  ).toBeVisible();
  await assessment.getByText("Coverage & limitations", { exact: true }).click();
  await expect(
    assessment.getByText("This assessment covers accessible resources", {
      exact: false,
    }),
  ).toBeVisible();
  await assessment.getByText("Evidence", { exact: true }).first().click();
  await expect(assessment.locator(".finding-evidence").first()).toBeVisible();
  await page.screenshot({
    path: "docs/design/discovery-desktop.png",
    fullPage: false,
  });
  let downloadPromise = page.waitForEvent("download");
  await assessment.getByRole("button", { name: "Download report" }).click();
  expect((await downloadPromise).suggestedFilename()).toContain(
    "cloudstead-assessment-",
  );
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: /Create a web app Turn/ }).click();
  await page
    .getByLabel("Web app name", { exact: true })
    .fill("mission-acceptance");
  await page.getByRole("radio", { name: "Python 3.12" }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    page.getByRole("radio", { name: "No database", exact: true }),
  ).toBeChecked();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByText("mission-acceptance", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Create architecture draft" }).click();
  await expect(
    page.getByRole("heading", { name: "DevOps review", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Ready for a Terraform plan", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "docs/design/mission-draft-desktop.png",
    fullPage: false,
  });
  downloadPromise = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download Terraform", exact: true })
    .click();
  const configDownload = await downloadPromise;
  expect(configDownload.suggestedFilename()).toMatch(/\.tf\.json$/);
  const { readFile } = await import("node:fs/promises");
  const exportedConfig = await readFile((await configDownload.path())!, "utf8");
  expect(
    JSON.parse(exportedConfig).resource.azurerm_linux_web_app,
  ).toBeTruthy();
  downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download DevOps kit" }).click();
  const kit = JSON.parse(
    await readFile((await (await downloadPromise).path())!, "utf8"),
  );
  expect(kit.files.some((f: { path: string }) => f.path.endsWith(".mjs"))).toBe(
    true,
  );
  await page
    .getByRole("button", { name: "Create Terraform plan", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Approve and apply" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Approve and apply" }).click();
  await page.getByRole("button", { name: "Confirm and apply" }).click();
  await expect(
    page.getByRole("dialog").getByText("Completed", { exact: true }),
  ).toBeVisible({ timeout: 20000 });
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: /Review Terraform Get/ }).click();
  await page.getByLabel("Run title").fill("Review exported web app");
  await page.getByLabel("Terraform JSON", { exact: true }).fill(exportedConfig);
  await page.getByRole("button", { name: "Review configuration" }).click();
  await expect(
    page.getByText("Ready for a Terraform plan", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.reload();
  await expect(
    page.getByRole("button", { name: /Review exported web app/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Review Terraform Get/ }).click();
  await page.getByLabel("Run title").fill("Unsafe public storage review");
  await page.getByLabel("Terraform JSON", { exact: true }).fill(
    JSON.stringify({
      resource: {
        azurerm_storage_account: {
          unsafe: {
            name: "unsafe123",
            resource_group_name: "rg-northstar-sandbox",
            location: "westeurope",
            account_tier: "Standard",
            account_replication_type: "LRS",
            public_network_access_enabled: true,
          },
        },
      },
    }),
  );
  await page.getByRole("button", { name: "Review configuration" }).click();
  await expect(
    page.getByText("Changes required before planning", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create Terraform plan", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page
    .getByRole("button", {
      name: "Solution architect: View activity",
      exact: true,
    })
    .click();
  const architect = page.getByRole("dialog", {
    name: "Solution architect · Agent activity",
  });
  await expect(
    architect.getByRole("button", { name: /Web app: mission-acceptance-dev/ }),
  ).toBeVisible();
  await expect(
    architect.getByRole("button", { name: /Unsafe public storage review/ }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", {
      name: "DevOps reviewer: View activity",
      exact: true,
    })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Unsafe public storage review/ })
    .click();
  await expect(
    page
      .getByRole("dialog")
      .getByText("Changes required before planning", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.screenshot({
    path: "docs/design/missions-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "docs/design/missions-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: /Audit my cloud Find/ }).click();
  await expect(
    assessment.getByText("Assessment captured:", { exact: false }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "docs/design/discovery-mobile.png",
    fullPage: false,
  });
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1505, height: 1045 });
  await page
    .getByRole("combobox", { name: "Choose a connection", exact: true })
    .selectOption({ label: "Northstar sandbox / Azure · Simulated sandbox" });
  await page
    .getByRole("button", {
      name: "Cloudstead Core: Mission control",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("dialog").getByRole("button", {
      name: /mission-acceptance|Unsafe public storage review/,
    }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  expect(errors).toEqual([]);
});

test("AWS and Google Cloud samples reuse the scoped read-only journey", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Explore the sandbox" }).click();
  for (const provider of ["aws", "gcp"] as const) {
    const providerName = provider === "aws" ? "AWS" : "Google Cloud";
    const name = `${providerName} acceptance sample`;
    await page.getByRole("link", { name: "Connections", exact: true }).click();
    await page
      .getByRole("button", { name: "Add sandbox", exact: true })
      .click();
    await page
      .getByLabel("Cloud provider", { exact: true })
      .selectOption(provider);
    await page.getByLabel("Connection name", { exact: true }).fill(name);
    const created = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/connections/sandbox") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Create", exact: true }).click();
    const connection = await (await created).json();
    expect(connection.mode).toBe(provider);
    expect(connection.simulated).toBe(true);
    const assessment = page.getByRole("dialog", {
      name: "Latest cloud assessment",
    });
    await expect(assessment).toBeVisible();
    await expect(
      assessment.getByText(
        "Sandbox assessment · simulated configuration evidence",
      ),
    ).toBeVisible();
    await expect(
      assessment.getByText("Assessment captured:", { exact: false }),
    ).toBeVisible();
    await assessment
      .getByText("Coverage & limitations", { exact: true })
      .click();
    await expect(
      assessment
        .getByText(/not.*(complete|compliance)|does not establish/i)
        .first(),
    ).toBeVisible();
    const downloaded = page.waitForEvent("download");
    await assessment.getByRole("button", { name: "Download report" }).click();
    const { readFile } = await import("node:fs/promises");
    const report = JSON.parse(
      await readFile((await (await downloaded).path())!, "utf8"),
    );
    expect(report.mode).toBe(provider);
    expect(report.simulated).toBe(true);
    expect(report.connectionId).toBe(connection.id);
    expect(report.summary.resourceCount).toBeGreaterThan(0);
    expect(report.coverage.limitations.length).toBeGreaterThan(0);
    expect(JSON.stringify(report)).not.toMatch(
      /secretAccessKey|privateKey|sessionToken/,
    );
    await page.keyboard.press("Escape");
    await page.getByRole("link", { name: "Home", exact: true }).click();
    await expect(
      page.getByRole("region", { name: "Agent network" }),
    ).toBeVisible();
    await expect(page.locator(".agent-portrait")).toHaveCount(7);
    await expect(
      page.getByRole("button", { name: /^Create a web app/ }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: /^Review Terraform/ }),
    ).toBeDisabled();
    await page
      .getByRole("button", {
        name: "Cloudstead Core: Mission control",
        exact: true,
      })
      .click();
    await expect(
      page
        .getByRole("dialog")
        .getByRole("button", { name: /^Create a web app/ }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    await page
      .getByRole("button", { name: "Cloud scout: View activity", exact: true })
      .click();
    await expect(assessment.getByText(name, { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("link", { name: "Resources", exact: true }).click();
    await page
      .getByRole("button", { name: "Sync inventory", exact: true })
      .click();
    await expect(page.locator("tbody tr").first()).toBeVisible();
    await expect(
      page.getByRole("columnheader", { name: "Scope", exact: true }),
    ).toBeVisible();
    await page.locator("tbody tr").first().getByRole("button").click();
    await expect(
      page.getByRole("dialog").getByText("Resource ID", { exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("link", { name: "Connections", exact: true }).click();
    await page
      .getByRole("button", { name: "Connect a cloud", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: new RegExp(`^${providerName}`) })
      .click();
    await expect(
      page
        .getByRole("dialog")
        .getByText("Real cloud credentials are disabled in this demo.", {
          exact: false,
        }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("dialog")
        .getByRole("button", { name: "Verify and connect", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByLabel(
        provider === "aws"
          ? "Secret access key"
          : "Service account private key (PEM)",
        { exact: true },
      ),
    ).toHaveCount(0);
    const guideDownload = page.waitForEvent("download");
    await page
      .getByRole("dialog")
      .getByRole("link", { name: "Read-only setup guides" })
      .click();
    expect((await guideDownload).suggestedFilename()).toContain(provider);
    await page.keyboard.press("Escape");
    await page.getByRole("link", { name: "Home", exact: true }).click();
    const toast = page.getByRole("button", { name: "Dismiss notification" });
    if (await toast.isVisible()) await toast.click();
    await page.screenshot({
      path: `docs/design/${provider}-home-desktop.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 320, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    for (const button of await page
      .locator(".network-agent, .network-core")
      .all())
      await button.click({ trial: true });
    await page.screenshot({
      path: `docs/design/${provider}-home-mobile.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 1505, height: 1045 });
  }
  expect(errors).toEqual([]);
});

test("retained partial inventory keeps its coverage warning visible", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore the sandbox" }).click();
  await page.route("**/api/overview", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    for (const connection of data.connections) {
      connection.error =
        "Inventory coverage is partial. Review the audit coverage details.";
      connection.lastSync = "2026-01-01T00:00:00.000Z";
    }
    await route.fulfill({ response, json: data });
  });
  await page.goto("/#resources");
  await page.reload();
  await expect(
    page
      .getByRole("status")
      .getByText("Inventory coverage is partial.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByText("Inventory observed:", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Shown resources may be incomplete or retained from an earlier read.",
      { exact: false },
    ),
  ).toBeVisible();
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await page.getByRole("link", { name: "Resources", exact: true }).click();
  await expect(
    page
      .getByRole("status")
      .getByText("Inventory coverage is partial.", { exact: false }),
  ).toBeVisible();
});
