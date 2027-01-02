import { expect, Page, test } from "@playwright/test";

async function badgeIn(page: Page, username: string) {
  await page.getByLabel("Username").fill(username);
  await page.getByRole("button", { name: "Enter night station" }).click();
  await expect(page.getByRole("button", { name: "Badge out" })).toBeVisible();
}

async function badgeOut(page: Page) {
  await page.getByRole("button", { name: "Badge out" }).click();
}

function clip(page: Page, patientRef: string) {
  // The clipboard card carries the clock chip; the Escalated card does not.
  return page.locator("button.clip", { hasText: patientRef }).filter({ has: page.locator(".chip") });
}

test("overdue request is escalated, then acknowledged, and survives reload", async ({ page }) => {
  const reason = "No transport assigned and MRI is holding the slot";
  const directive = "Send Transport 2 now and call MRI";
  const escalated = page.getByRole("region", { name: "Escalated" });
  const detail = page.getByRole("region", { name: "Request detail" });
  const timeline = page.locator(".timeline");

  await page.goto("/");
  await badgeIn(page, "charge");
  await expect(clip(page, "LN-1038")).toContainText(/\d+ min overdue/);

  await clip(page, "LN-1038").click();
  await detail.getByLabel("Escalation reason").fill(reason);
  await detail.getByRole("button", { name: "Escalate" }).click();
  await expect(escalated).toContainText("LN-1038");
  await expect(escalated.getByRole("heading")).toHaveText("Escalated (1)");

  await page.reload();
  await expect(escalated).toContainText("LN-1038");
  await badgeOut(page);

  await badgeIn(page, "supervisor");
  await clip(page, "LN-1038").click();
  await detail.getByLabel("Supervisor directive").fill(directive);
  await detail.getByRole("button", { name: "Acknowledge" }).click();
  await expect(detail).toContainText(directive);
  await expect(escalated).toHaveCount(0);

  await page.reload();
  await clip(page, "LN-1038").click();
  await expect(detail).toContainText(reason);
  await expect(detail).toContainText(directive);
  await expect(detail).toContainText("Avery Chen at");
  await expect(detail).toContainText("Morgan Hale at");
  await expect(detail.getByLabel("Supervisor directive")).toHaveCount(0);
  await expect(timeline.getByRole("listitem").filter({ hasText: reason })).toContainText("Escalated");
  await expect(timeline.getByRole("listitem").filter({ hasText: directive })).toContainText("Acknowledged");
});

test("charge nurse cannot escalate early; the supervisor can", async ({ page }) => {
  const patientRef = `LN-E${Date.now()}`;
  const detail = page.getByRole("region", { name: "Request detail" });

  await page.goto("/");
  await badgeIn(page, "charge");
  await page.getByLabel("Patient").fill(patientRef);
  await page.getByLabel("Origin").fill("ED Bay 2");
  await page.getByLabel("Destination").fill("CT");
  await page.getByLabel("Severity").selectOption("routine");
  await page.getByRole("button", { name: "Open request" }).click();

  await expect(detail.getByRole("heading", { name: patientRef })).toBeVisible();
  await expect(clip(page, patientRef)).toContainText("45 min left");
  await expect(detail.getByLabel("Escalation reason")).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "Escalate" })).toHaveCount(0);
  await badgeOut(page);

  await badgeIn(page, "supervisor");
  await clip(page, patientRef).click();
  await detail.getByLabel("Escalation reason").fill("Family is waiting at CT");
  await detail.getByRole("button", { name: "Escalate" }).click();
  await expect(page.getByRole("region", { name: "Escalated" })).toContainText(patientRef);
});
