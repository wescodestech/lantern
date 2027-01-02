import { APIRequestContext, expect, Page, test } from "@playwright/test";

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

const API = "http://localhost:8080";

// Acts as another signed-in person, outside the page under test.
async function callApi(request: APIRequestContext, username: string, path: string, data: object) {
  const login = await request.post(`${API}/auth/login`, { data: { username, password: "lantern" } });
  const { token } = await login.json();
  const response = await request.post(`${API}${path}`, {
    data,
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.ok()).toBe(true);
  return response.json();
}

function openRequest(request: APIRequestContext, patientRef: string) {
  return callApi(request, "charge", "/requests", {
    kind: "transport",
    patientRef,
    origin: "ED Bay 2",
    destination: "CT",
    severity: "routine",
  });
}

test("typed input survives the 30 second refetch", async ({ page, request }) => {
  const detail = page.getByRole("region", { name: "Request detail" });
  const mine = `LN-P${Date.now()}`;
  const theirs = `${mine}-B`;
  await openRequest(request, mine);

  await page.clock.install();
  await page.goto("/");
  await badgeIn(page, "supervisor");
  await clip(page, mine).click();
  await detail.getByLabel("Escalation reason").fill("Half typed reason");
  await page.getByLabel("Patient").fill("LN-DRAFT");

  // Appears on the board only once the poll has fetched and rendered.
  await openRequest(request, theirs);
  await page.clock.fastForward(31_000);
  await expect(clip(page, theirs)).toBeVisible();

  await expect(detail.getByRole("heading", { name: mine })).toBeVisible();
  await expect(detail.getByLabel("Escalation reason")).toHaveValue("Half typed reason");
  await expect(page.getByLabel("Patient")).toHaveValue("LN-DRAFT");
});

test("a good poll clears the poll error and keeps the action error", async ({ page, request }) => {
  const detail = page.getByRole("region", { name: "Request detail" });
  const patientRef = `LN-C${Date.now()}`;
  const created = await openRequest(request, patientRef);
  const conflict = page.getByText("Request is already escalated");
  const failedPoll = page.getByText("Failed to fetch");

  await page.clock.install();
  await page.goto("/");
  await badgeIn(page, "supervisor");
  await clip(page, patientRef).click();
  await detail.getByLabel("Escalation reason").fill("Second to act");
  await callApi(request, "supervisor", `/requests/${created.id}/escalate`, { reason: "First to act" });
  await detail.getByRole("button", { name: "Escalate" }).click();
  await expect(conflict).toBeVisible();

  await page.route(`${API}/requests`, (route) => route.abort());
  await page.clock.fastForward(31_000);
  await expect(failedPoll).toBeVisible();

  await page.unroute(`${API}/requests`);
  await page.clock.fastForward(31_000);
  await expect(failedPoll).toHaveCount(0);
  await expect(conflict).toBeVisible();
});

test("timeline is chronological and badge out drops drafts", async ({ page, request }) => {
  const detail = page.getByRole("region", { name: "Request detail" });
  const patientRef = `LN-T${Date.now()}`;
  const draftRef = `${patientRef}-D`;
  const created = await openRequest(request, patientRef);
  await callApi(request, "supervisor", `/requests/${created.id}/escalate`, { reason: "Raised first" });
  const units = await request.get(`${API}/units`, {
    headers: {
      Authorization: `Bearer ${
        (await (await request.post(`${API}/auth/login`, { data: { username: "transport", password: "lantern" } })).json())
          .token
      }`,
    },
  });
  const [unit] = await units.json();
  await callApi(request, "transport", `/requests/${created.id}/assign`, { unitId: unit.id });
  await callApi(request, "transport", `/requests/${created.id}/handoff`, { note: "Handed off second" });
  await openRequest(request, draftRef);

  await page.goto("/");
  await badgeIn(page, "supervisor");
  const entries = page.locator(".timeline li").filter({ hasText: patientRef }).filter({ hasNotText: draftRef });
  await expect(entries).toHaveText([/HANDED OFF/, /Raised first/, /Handed off second/]);

  await clip(page, draftRef).click();
  await detail.getByLabel("Escalation reason").fill("Abandoned draft");
  await badgeOut(page);
  await badgeIn(page, "supervisor");
  await clip(page, draftRef).click();
  await expect(detail.getByLabel("Escalation reason")).toHaveValue("");
});
