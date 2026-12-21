export async function run({ page }) {
  const before = await page.read('#status')
  await page.click('#toggle')
  const after = await page.read('#status')
  if (before === after) throw Error('开关状态未变化')
  return '已验证 · ' + after
}
