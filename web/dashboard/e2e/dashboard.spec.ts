import { test, expect } from '@playwright/test'

test.describe('Dashboard', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard/')
    await expect(page.getByText('Disconnected — reconnecting')).toBeHidden({ timeout: 10_000 })
  })

  test('loads and connects to daemon', async ({ page }) => {
    await expect(page).toHaveTitle('clauded')
  })

  // ── Tab Management ──────────────────────────────────────────────

  test('renders default Overview tab', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Overview' })).toBeVisible()
  })

  test('renders add-tab button', async ({ page }) => {
    await expect(page.getByRole('button', { name: '+' })).toBeVisible()
  })

  test('clicking + adds a new tab', async ({ page }) => {
    await page.getByRole('button', { name: '+' }).click()
    await expect(page.getByRole('button', { name: 'Tab 2' })).toBeVisible()
  })

  test('Ctrl+N adds a new tab', async ({ page }) => {
    await page.keyboard.press('Control+n')
    await expect(page.getByRole('button', { name: 'Tab 2' })).toBeVisible()
  })

  test('clicking a tab switches to it', async ({ page }) => {
    // Add a second tab
    await page.getByRole('button', { name: '+' }).click()
    const tab2 = page.getByRole('button', { name: 'Tab 2' })
    await expect(tab2).toBeVisible()

    // Click the new tab — it becomes active (accent border)
    await tab2.click()

    // The new tab should now be active (no widgets in new empty tab)
    // Verify Overview tab still exists
    await expect(page.getByRole('button', { name: 'Overview' })).toBeVisible()
  })

  test('Ctrl+W closes current tab when multiple tabs exist', async ({ page }) => {
    // Add a second tab and switch to it
    await page.getByRole('button', { name: '+' }).click()
    await page.getByRole('button', { name: 'Tab 2' }).click()

    // Close it (empty tab — no confirmation dialog)
    await page.keyboard.press('Control+w')

    // Tab 2 should be gone, Overview remains
    await expect(page.getByRole('button', { name: 'Tab 2' })).toBeHidden()
    await expect(page.getByRole('button', { name: 'Overview' })).toBeVisible()
  })

  test('Ctrl+W does not close the last remaining tab', async ({ page }) => {
    await page.keyboard.press('Control+w')
    // Overview tab should still be there
    await expect(page.getByRole('button', { name: 'Overview' })).toBeVisible()
  })

  // ── Editor Mode ─────────────────────────────────────────────────

  test('Ctrl+E toggles editor mode', async ({ page }) => {
    const doneButton = page.getByRole('button', { name: 'Done' })
    const wasEditing = await doneButton.isVisible()

    await page.keyboard.press('Control+e')
    if (wasEditing) {
      await expect(doneButton).toBeHidden()
    } else {
      await expect(doneButton).toBeVisible()
    }
  })

  test('editor toolbar shows Edit Layout label and Done button', async ({ page }) => {
    // Ensure editor mode is ON
    const doneButton = page.getByRole('button', { name: 'Done' })
    if (!(await doneButton.isVisible())) {
      await page.keyboard.press('Control+e')
    }

    await expect(page.getByText('Edit Layout', { exact: true })).toBeVisible()
    await expect(doneButton).toBeVisible()
  })

  test('editor toolbar has widget picker dropdown', async ({ page }) => {
    // Ensure editor mode is ON
    if (!(await page.getByRole('button', { name: 'Done' }).isVisible())) {
      await page.keyboard.press('Control+e')
    }

    const picker = page.locator('select')
    await expect(picker).toBeVisible()

    // Should have the placeholder option
    await expect(picker.locator('option[disabled]')).toHaveText('Add widget…')

    // Should list available widget types
    const options = picker.locator('option:not([disabled])')
    const names = await options.allTextContents()
    expect(names).toContain('Agent List')
    expect(names).toContain('Agent Output')
    expect(names).toContain('Activity Feed')
    expect(names).toContain('Costs')
    expect(names).toContain('Q&A')
    expect(names).toContain('Status Bar')
  })

  test('widget picker adds a widget to the grid', async ({ page }) => {
    // Ensure editor mode is ON
    if (!(await page.getByRole('button', { name: 'Done' }).isVisible())) {
      await page.keyboard.press('Control+e')
    }

    // Count grid items before
    const gridItemsBefore = await page.locator('.react-grid-item').count()

    // Select "Costs" from the picker
    await page.locator('select').selectOption({ label: 'Costs' })

    // A new grid item should appear
    await expect(page.locator('.react-grid-item')).toHaveCount(gridItemsBefore + 1)
  })

  test('remove button removes a widget in editor mode', async ({ page }) => {
    // Ensure editor mode is ON
    if (!(await page.getByRole('button', { name: 'Done' }).isVisible())) {
      await page.keyboard.press('Control+e')
    }

    // Get the widget ID of the first grid item
    const firstItemKey = await page.locator('.react-grid-item').first().evaluate(
      el => el.getAttribute('data-grid-id') ?? el.querySelector('[style]')?.textContent
    )
    const gridItemsBefore = await page.locator('.react-grid-item').count()
    expect(gridItemsBefore).toBeGreaterThan(0)

    // Click the × remove button via the store to avoid react-grid-layout race
    await page.evaluate(() => {
      const removeBtn = document.querySelector('.react-grid-item button[title="Remove widget"]')
      if (removeBtn) (removeBtn as HTMLButtonElement).click()
    })

    // Wait for React to process the removal
    await page.waitForTimeout(500)

    const gridItemsAfter = await page.locator('.react-grid-item').count()
    expect(gridItemsAfter).toBe(gridItemsBefore - 1)
  })

  test('Done button exits editor mode', async ({ page }) => {
    // Ensure editor mode is ON
    const doneButton = page.getByRole('button', { name: 'Done' })
    if (!(await doneButton.isVisible())) {
      await page.keyboard.press('Control+e')
    }
    await expect(doneButton).toBeVisible()

    await doneButton.click()
    await expect(doneButton).toBeHidden()
  })

  test('drag handles only visible in editor mode', async ({ page }) => {
    // Ensure editor mode is OFF
    const doneButton = page.getByRole('button', { name: 'Done' })
    if (await doneButton.isVisible()) {
      await page.keyboard.press('Control+e')
    }
    await expect(page.locator('.drag-handle')).toHaveCount(0)

    // Toggle ON
    await page.keyboard.press('Control+e')
    const handles = page.locator('.drag-handle')
    expect(await handles.count()).toBeGreaterThan(0)
  })

  // ── Default Widgets ─────────────────────────────────────────────

  test('renders Agent Output widget with header', async ({ page }) => {
    await expect(page.getByText('AGENT OUTPUT')).toBeVisible()
    await expect(page.getByText('no selection')).toBeVisible()
  })

  test('renders Activity Feed widget with header', async ({ page }) => {
    await expect(page.getByText('Activity', { exact: true })).toBeVisible()
    await expect(page.getByText('live')).toBeVisible()
  })

  test('renders Costs widget with header', async ({ page }) => {
    await expect(page.getByText('COSTS')).toBeVisible()
    await expect(page.getByText('session total')).toBeVisible()
  })

  test('renders Q&A widget with header', async ({ page }) => {
    await expect(page.getByText('Q&A')).toBeVisible()
    await expect(page.getByText('across all agents')).toBeVisible()
  })

  test('Costs widget shows $0.00 with no agents', async ({ page }) => {
    await expect(page.getByText('$0.00')).toBeVisible()
  })

  test('Activity Feed shows empty state', async ({ page }) => {
    await expect(page.getByText('no activity yet')).toBeVisible()
  })

  test('Q&A shows empty state', async ({ page }) => {
    await expect(page.getByText('No conversation yet.')).toBeVisible()
  })

  test('Agent Output shows empty state with no selection', async ({ page }) => {
    await expect(page.getByText('Select an agent to view output.')).toBeVisible()
  })

  // ── Agent List Panel ────────────────────────────────────────────

  test('renders Agent List in left panel', async ({ page }) => {
    const agentsHeader = page.locator('[role="button"][aria-expanded]').first()
    await expect(agentsHeader).toBeVisible()
    await expect(agentsHeader).toHaveAttribute('aria-expanded', 'true')
  })

  test('Agent List shows "No agents" in empty state', async ({ page }) => {
    await expect(page.getByText('No agents')).toBeVisible()
  })

  test('Agent List section is collapsible', async ({ page }) => {
    const agentsHeader = page.locator('[role="button"][aria-expanded]').first()
    const noAgents = page.getByText('No agents')

    // Initially expanded
    await expect(noAgents).toBeVisible()

    // Collapse
    await agentsHeader.click()
    await expect(noAgents).toBeHidden()
    await expect(agentsHeader).toHaveAttribute('aria-expanded', 'false')

    // Expand again
    await agentsHeader.click()
    await expect(noAgents).toBeVisible()
    await expect(agentsHeader).toHaveAttribute('aria-expanded', 'true')
  })

  // ── Status Bar ──────────────────────────────────────────────────

  test('status bar shows connection status', async ({ page }) => {
    await expect(page.getByText('connected', { exact: true })).toBeVisible()
  })

  test('status bar shows keyboard shortcuts', async ({ page }) => {
    await expect(page.getByText('Ctrl+E')).toBeVisible()
    await expect(page.getByText('Edit layout')).toBeVisible()
    await expect(page.getByText('New tab')).toBeVisible()
    await expect(page.getByText('New agent')).toBeVisible()
    // "Send input" and "Accept/Deny" are context-sensitive — only shown when agents are waiting
  })

  test('status bar shows WebSocket URL', async ({ page }) => {
    await expect(page.getByText(/ws:\/\/localhost:\d+\/ws/)).toBeVisible()
  })

  // ── No Crashes ──────────────────────────────────────────────────

  test('no page errors on load', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', err => errors.push(err.message))

    await page.goto('/dashboard/')
    await expect(page.getByText('Disconnected — reconnecting')).toBeHidden({ timeout: 10_000 })

    // Let the page settle
    await page.waitForTimeout(500)
    expect(errors).toHaveLength(0)
  })

  test('no page errors after Ctrl+E toggle', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', err => errors.push(err.message))

    await page.keyboard.press('Control+e')
    await page.waitForTimeout(500)

    expect(errors).toHaveLength(0)
  })
})
