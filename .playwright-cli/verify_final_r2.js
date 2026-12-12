async (page) => {
  const results = { consoleErrors: [], pageErrors: [] };
  page.on("console", (msg) => {
    if (msg.type() === "error") results.consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    results.pageErrors.push(String(err));
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(2500);

  const nikInput = page.locator('[data-testid="login-nik-input"], input[placeholder*="NIK" i]').first();
  if (await nikInput.isVisible({ timeout: 3000 }).catch(() => false)) {
    await nikInput.fill("22000134");
    await page.locator('[data-testid="login-password-input"], input[type="password"]').first().fill("m238");
    await page.locator('[data-testid="login-submit-btn"], button:has-text("Masuk")').first().click();
  }

  await page.locator('[data-testid="header-cart-btn"]').waitFor({ state: "visible", timeout: 15000 });
  await page.waitForTimeout(500);

  // Add 1 device from Komparasi if cart empty
  const cartText = await page.locator('[data-testid="header-cart-btn"]').innerText().catch(() => "");
  if (!cartText || /\b0\s*$/.test(cartText.trim())) {
    const addBtn = page.locator('button:has-text("Tambah ke Simulasi"), button:has-text("+ Tambah")').first();
    if (await addBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await addBtn.click();
      await page.waitForTimeout(400);
      const modalTitle = page.locator('#staff-batch-modal-title');
      if (await modalTitle.isVisible({ timeout: 1500 }).catch(() => false)) {
        const holdBtn = page.locator('button:has-text("Hold & Tambahkan")');
        if (await holdBtn.isVisible({ timeout: 800 }).catch(() => false)) {
          await holdBtn.click();
        } else {
          await page.locator('[aria-labelledby="staff-batch-modal-title"] button[type="submit"]').click();
        }
        await page.waitForTimeout(400);
      }
    }
  }

  await page.locator('button:has-text("Simulasi")').first().click();
  await page.waitForTimeout(500);
  await page.locator('button:has-text("BNPL")').first().click();
  await page.waitForTimeout(400);

  await page.locator('[data-testid="bnpl-partner-select"]').selectOption("SPAYLATER");
  await page.waitForTimeout(250);
  await page.locator('[data-testid="payment-tenor-buttons"] button:has-text("6 Bln")').click();
  await page.waitForTimeout(200);
  await page.locator('[data-testid="bnpl-promo-option"]').nth(1).click();
  await page.waitForTimeout(250);

  const readState = () =>
    page.evaluate(() => {
      const options = Array.from(document.querySelectorAll('[data-testid="bnpl-promo-option"]'));
      const activeCount = options.filter((el) => el.getAttribute("aria-pressed") === "true").length;
      const bodyText = document.body.innerText;
      const monthlyMatch = bodyText.match(/Rp\s*[\d.]+\/bln/i)?.[0] || "";
      const labels = options.map((el) => el.textContent.replace(/\s+/g, " ").trim());
      const badRp = labels.filter((t) => /Admin\s+Rp\s+\d{1,2}(\D|$)/.test(t));
      return {
        sw: document.documentElement.scrollWidth,
        iw: window.innerWidth,
        optionCount: options.length,
        activeCount,
        badRp,
        monthlyMatch,
      };
    });

  const desktop = await readState();

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.waitForTimeout(350);
  const tablet = await readState();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(350);
  const mobileSamePromo = await readState();

  await page.locator('[data-testid="bnpl-partner-select"]').selectOption("AKULAKU");
  await page.waitForTimeout(250);
  await page.locator('[data-testid="payment-tenor-buttons"] button:has-text("12 Bln")').click();
  await page.waitForTimeout(200);
  await page.locator('[data-testid="bnpl-promo-option"]').nth(2).click();
  await page.waitForTimeout(200);
  const mobileAkulaku = await readState();

  // Clean up cart item if added
  await page.locator('button:has-text("Kosongkan")').click().catch(() => {});
  await page.waitForTimeout(300);

  return JSON.stringify({ desktop, tablet, mobileSamePromo, mobileAkulaku, results });
}
