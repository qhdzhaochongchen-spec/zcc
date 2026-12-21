export async function run({ page }) {
  await page.wait('#status')
  const status = await page.read('#status')
  const count = await page.read('#count')
  return status + ' · 已切换 ' + count + ' 次'
}
