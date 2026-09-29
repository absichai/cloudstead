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
    .selectOption({ label: "Northstar sandbox · Sandbox" });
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
