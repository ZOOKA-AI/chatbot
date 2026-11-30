import { expect, test } from "@playwright/test";
import { workspaceCapabilities } from "@/lib/navigation";
import { requireAcceptanceCredentials } from "./acceptance-guard";

const email = process.env.ZOOKA_TEST_USER_EMAIL ?? "";
const password = process.env.ZOOKA_TEST_USER_PASSWORD ?? "";
const hasTestAccount = Boolean(email && password);

requireAcceptanceCredentials([
  {
    name: "workspace-user",
    email,
    password,
  },
]);

async function signIn(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.getByPlaceholder(/user@acme\.com/i).fill(email);
  await page.getByLabel(/password|كلمة المرور/i).fill(password);
  await page.getByRole("button", { name: /sign in|دخول/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
    timeout: 30_000,
  });
}

test.describe("workspace navigation browser coverage", () => {
  // biome-ignore lint/suspicious/noSkippedTests: authenticated route checks require workspace credentials.
  test.skip(
    !hasTestAccount,
    "Set ZOOKA_TEST_USER_EMAIL and ZOOKA_TEST_USER_PASSWORD for authenticated navigation coverage."
  );

  test("desktop capability grid opens every primary destination without a 404", async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([
      {
        name: "zooka_lang",
        value: "en",
        url: baseURL ?? "http://localhost:3000",
      },
    ]);
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 1000 });

    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    for (const capability of workspaceCapabilities) {
      await page.goto("/");
      const link = page
        .getByRole("navigation", { name: "Workspace capabilities" })
        .locator(`a[href="${capability.href}"]`);
      await expect(link).toBeVisible();
      await link.click();
      await expect
        .poll(() => new URL(page.url()).pathname)
        .toBe(capability.href);
      await expect(page).not.toHaveURL(/\/login(?:\?|$)/);
      await expect(page.locator("body")).not.toContainText(
        /404|This page could not be found|Application error/i
      );
      await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    }
    expect(pageErrors).toEqual([]);

    await page.goto("/workspace/home");
    await page.getByTestId("workspace-navigation-search").click();
    await expect(page.getByRole("dialog")).toHaveAttribute("dir", "ltr");
    await page
      .getByRole("textbox", { name: "Search pages and tools..." })
      .fill("Notifications");
    const notifications = page.locator(
      '[data-testid="workspace-navigation-result"][data-href="/settings#notifications"]'
    );
    await expect(notifications).toBeVisible();
    await expect(notifications).toContainText("Not ready");
    await notifications.click();
    await expect(page).toHaveURL(/\/settings#notifications$/);
    await expect(page.locator("body")).toContainText(
      "Notification preferences are not available yet."
    );

    await page.goto("/workspace/home");
    await page.getByTestId("workspace-navigation-search").click();
    await page
      .getByRole("textbox", { name: "Search pages and tools..." })
      .fill("Studio console");
    const workspaceStudio = page.locator(
      '[data-testid="workspace-navigation-result"][data-href="/workspace/studio"]'
    );
    await expect(workspaceStudio).toBeVisible();
    await workspaceStudio.click();
    await expect(page).toHaveURL(/\/workspace\/studio$/);
  });

  test("mobile capability grid opens every primary destination in Arabic RTL", async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([
      {
        name: "zooka_lang",
        value: "ar",
        url: baseURL ?? "http://localhost:3000",
      },
    ]);
    await signIn(page);
    await page.setViewportSize({ width: 390, height: 844 });

    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    for (const capability of workspaceCapabilities) {
      await page.goto("/");
      const link = page
        .getByRole("navigation", { name: "إمكانات مساحة العمل" })
        .locator(`a[href="${capability.href}"]`);
      await expect(link).toBeVisible();
      await link.click();
      await expect
        .poll(() => new URL(page.url()).pathname)
        .toBe(capability.href);
      await expect(page).not.toHaveURL(/\/login(?:\?|$)/);
      await expect(page.locator("body")).not.toContainText(
        /404|This page could not be found|Application error|لا يمكن العثور على الصفحة/i
      );
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    }
    expect(pageErrors).toEqual([]);

    await page.goto("/workspace/home");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: /more|المزيد/i }).click();
    await page.getByTestId("workspace-navigation-search").click();
    await expect(page.getByRole("dialog")).toHaveAttribute("dir", "rtl");
    await page
      .getByRole("textbox", { name: "ابحث عن صفحة أو أداة..." })
      .fill("الإشعارات");
    const notifications = page.locator(
      '[data-testid="workspace-navigation-result"][data-href="/settings#notifications"]'
    );
    await expect(notifications).toBeVisible();
    await expect(notifications).toContainText("غير جاهز");
    await notifications.click();
    await expect(page).toHaveURL(/\/settings#notifications$/);
    await expect(page.locator("body")).toContainText(
      "تفضيلات الإشعارات غير متاحة بعد."
    );

    await page.goto("/workspace/home");
    await page.getByRole("button", { name: /more|المزيد/i }).click();
    await page.getByTestId("workspace-navigation-search").click();
    await page
      .getByRole("textbox", { name: "ابحث عن صفحة أو أداة..." })
      .fill("لوحة تحكم الاستوديو");
    const workspaceStudio = page.locator(
      '[data-testid="workspace-navigation-result"][data-href="/workspace/studio"]'
    );
    await expect(workspaceStudio).toBeVisible();
    await workspaceStudio.click();
    await expect(page).toHaveURL(/\/workspace\/studio$/);
  });
});
