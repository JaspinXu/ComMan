import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: "output/playwright/results",
  snapshotPathTemplate: "{testDir}/snapshots/{arg}{ext}",
  use: { baseURL: "http://127.0.0.1:4173", viewport: { width: 1440, height: 1000 }, locale: "zh-CN", timezoneId: "Asia/Singapore" },
  // 0.5% absorbs font rasterization differences between local Windows 11 and the CI
  // Windows Server image (~0.2%); layout changes are far larger (removing a column ~9%).
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.005, animations: "disabled" } },
  webServer: {
    command: "npm run start -- --port 4173", url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI, timeout: 60000,
  },
});
