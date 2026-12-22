import { expect, test } from "@playwright/test";

test("Checkout", async ({ page }) => {
  await page.setContent(`
    <button onclick="this.disabled=true; document.querySelector('output').textContent='Order placed'">Checkout</button>
    <output></output>
  `);
  const checkout = page.getByRole("button", { name: "Checkout" });
  await checkout.click();
  await expect(checkout).toBeDisabled();
  await expect(page.getByRole("status")).toHaveText("Order placed");
});
