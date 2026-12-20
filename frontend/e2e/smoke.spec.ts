import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

// The API is mocked with the saved storm demo, so this checks the whole browser flow
// (form, loading, results, map, heatmap controls) without any third-party service.
const storm = readFileSync(new URL("../public/demo/storm.json", import.meta.url), "utf-8");

test.beforeEach(async ({ page }) => {
  // Basemap tiles are not under test; keep the run offline-safe.
  await page.route(/tiles\.openfreemap\.org/, (route) => route.abort());
  await page.route("**/api/geocode/suggest*", (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") ?? "";
    const place = q.toLowerCase().startsWith("chi")
      ? { label: "Chicago, IL", lat: 41.8781, lng: -87.6298 }
      : { label: "Denver, CO", lat: 39.7392, lng: -104.9903 };
    return route.fulfill({ json: { results: [place] } });
  });
  await page.route("**/api/routes/analyze", (route) =>
    route.fulfill({ contentType: "application/json", body: storm }),
  );
});

test("a driver compares three routes and scrubs the forecast", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("combobox", { name: "Origin" }).fill("chi");
  await page.getByRole("option", { name: "Chicago, IL" }).click();
  await page.getByRole("combobox", { name: "Destination" }).fill("den");
  await page.getByRole("option", { name: "Denver, CO" }).click();
  await page.getByLabel(/load weight/i).fill("42000");
  await page.getByRole("button", { name: /find safest route/i }).click();

  const routes = page.getByRole("button", { name: /^Route [ABC]/ });
  await expect(routes).toHaveCount(3);
  await expect(page.getByText("Recommended")).toBeVisible();
  await expect(page.locator(".pin--origin")).toBeVisible();

  // Choosing another route moves the selection.
  await routes.first().click();
  await expect(routes.first()).toHaveAttribute("aria-pressed", "true");

  // The forecast slider changes the clock label without another API call.
  let apiCalls = 0;
  page.on("request", (request) => {
    if (request.url().includes("/api/")) apiCalls += 1;
  });
  const slider = page.getByRole("slider", { name: /forecast hour/i });
  await slider.fill("12");
  await expect(page.getByText(/\(\+12 h\)/)).toBeVisible();
  expect(apiCalls).toBe(0);

  // The page itself never scrolls; only the results panel does.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("an upstream failure is explained and can be retried", async ({ page }) => {
  await page.unroute("**/api/routes/analyze");
  let calls = 0;
  await page.route("**/api/routes/analyze", (route) => {
    calls += 1;
    return calls === 1
      ? route.fulfill({ status: 502, json: { error: "A routing or weather service is unavailable. Please try again." } })
      : route.fulfill({ contentType: "application/json", body: storm });
  });
  await page.goto("/");

  await page.getByRole("combobox", { name: "Origin" }).fill("chi");
  await page.getByRole("option", { name: "Chicago, IL" }).click();
  await page.getByRole("combobox", { name: "Destination" }).fill("den");
  await page.getByRole("option", { name: "Denver, CO" }).click();
  await page.getByLabel(/load weight/i).fill("42000");
  await page.getByRole("button", { name: /find safest route/i }).click();

  await expect(page.getByRole("alert")).toContainText("unavailable");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: /^Route [ABC]/ })).toHaveCount(3);
});

test("on a phone the map sits between the form and the results", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?demo=storm");
  await expect(page.getByRole("button", { name: /^Route [ABC]/ })).toHaveCount(3);

  const top = (selector: string) =>
    page.locator(selector).evaluate((node) => node.getBoundingClientRect().top + window.scrollY);
  const [form, map, results] = [await top(".search"), await top(".stage"), await top(".panel__results")];
  expect(form).toBeLessThan(map);
  expect(map).toBeLessThan(results);

  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(sideways).toBeLessThanOrEqual(0);
});
