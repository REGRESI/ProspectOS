import { test, expect } from "@playwright/test";

/*
 * Karriere-Netzwerk with a synthetic LinkedIn export. Fictional people only; nothing is
 * sent and no request reaches LinkedIn.
 */
const EXPORT = [
  "Notes:",
  '"When exporting your connection data, you may notice that some of the email addresses are missing."',
  "",
  "First Name,Last Name,URL,Email Address,Company,Position,Connected On",
  "Anna,Beispiel,https://www.linkedin.com/in/fictional-anna,,Fiktiv Vermögensverwaltung GmbH,Geschäftsführerin,15 Oct 2026",
  "Ben,Muster,https://www.linkedin.com/in/fictional-ben,,Deutsche Bank,Private Banker,02 Jan 2021",
  "Cara,Test,https://www.linkedin.com/in/fictional-cara,,McKinsey & Company,Werkstudentin,01 Mar 2025",
  "Dirk,Demo,https://www.linkedin.com/in/fictional-dirk,,Fitnessstudio Beispiel,Trainer,05 May 2024",
].join("\n");

test("LinkedIn export → sectors → message draft → status persists", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Demo-Workspace öffnen" }).click();
  await expect(page).toHaveURL(/today/);
  await page.goto("/network");
  await page.getByPlaceholder("Vorname Nachname").fill("Max Muster");
  await page
    .locator(".upload-zone input")
    .setInputFiles({ name: "Connections.csv", mimeType: "text/csv", buffer: Buffer.from(EXPORT) });
  await expect(page.getByText(/3 Treffer, sortiert nach Priorität/)).toBeVisible();
  const first = page.locator(".network-row").first();
  await expect(first).toContainText("Anna Beispiel");
  await expect(first).toContainText("Vermögensverwaltung & Private Banking");
  await first.getByRole("button", { name: "Nachricht" }).click();
  const text = page.getByRole("dialog").locator("textarea");
  await expect(text).toHaveValue(/^Hallo Anna Beispiel,/);
  await expect(text).toHaveValue(/Max Muster$/);
  await page.getByRole("button", { name: "Als angeschrieben markieren" }).click();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.locator(".network-row").first().locator("select")).toHaveValue("contacted");
});
