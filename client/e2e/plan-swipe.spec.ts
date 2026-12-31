import { expect, test } from '@playwright/test';

test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' });

test('Plan columns follow a swipe and settle on whole days across a month boundary', async ({ page }) => {
  // Set but running: a stopped clock would make every swipe look instant.
  await page.clock.install({ time: new Date('2026-12-31T12:00:00-05:00') });
  await page.goto('/connect');
  await page.getByText('Explore with sample data').click();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByText('Plan', { exact: true }).click();
  await page.getByLabel('Calendar view').click();
  await page.getByText('3 days', { exact: true }).click();
  // The closing menu still covers the columns, and would take the first touch.
  await expect(page.getByText('2 days', { exact: true })).toHaveCount(0);

  const session = await page.context().newCDPSession(page);
  const y = 550;
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] });
  /** Drags in steps and leaves the finger down. */
  const drag = async (from: number, dx: number) => {
    await touch('touchStart', from);
    for (let i = 1; i <= 12; i++) await touch('touchMove', from + (dx * i) / 12);
  };
  /** Lets go from a standstill, so where the columns land is down to distance alone. */
  const release = async () => {
    await page.waitForTimeout(150);
    await touch('touchEnd');
  };

  const day = (name: string) => page.getByText(name, { exact: true });
  const left = async (name: string) => (await day(name).boundingBox())!.x;
  /** The three days showing, once the columns have stopped. */
  const expectDays = async (shown: string[], hidden: string[]) => {
    for (const name of shown) await expect(day(name)).toBeInViewport({ ratio: 1 });
    for (const name of hidden) await expect(day(name)).not.toBeInViewport();
  };
  await expectDays(['THU', 'FRI', 'SAT'], ['WED', 'SUN']);
  // Every column starts at the left edge for a moment before it is placed along the track.
  await expect.poll(async () => (await left('FRI')) - (await left('THU'))).toBeGreaterThan(100);
  const thursday = await left('THU');
  const friday = await left('FRI');
  const column = friday - thursday;

  /** The calendar's shading, counted in days from the left of its row. */
  const bandDay = () =>
    page.getByTestId('range-band').evaluateAll((bands) => {
      for (const band of bands) {
        const row = band.parentElement!.getBoundingClientRect();
        const showing = getComputedStyle(band).opacity === '1' && row.x >= 0 && row.x < innerWidth;
        if (showing) return ((band.getBoundingClientRect().x - row.x) / row.width) * 7;
      }
      return null;
    });
  await expect.poll(bandDay).toBeCloseTo(4, 1);

  // Under the finger, before it lifts.
  await drag(310, -110);
  await expect.poll(() => left('FRI')).toBeLessThan(friday - 50);
  await expect(day('SUN')).toBeInViewport();
  // The shading is part way too, by as much as the columns are.
  const moved = (friday - (await left('FRI'))) / column;
  expect(moved).toBeGreaterThan(0.3);
  expect(await bandDay()).toBeCloseTo(4 + moved, 1);
  await release();
  await expect.poll(bandDay).toBeCloseTo(5, 1);
  await expectDays(['FRI', 'SAT', 'SUN'], ['THU', 'MON']);
  await expect.poll(() => left('FRI')).toBeCloseTo(thursday, 0);

  // Too short to turn a day: back to where it was.
  await drag(80, 45);
  await release();
  await expect.poll(() => left('FRI')).toBeCloseTo(thursday, 0);

  // Two days in one motion, and back again.
  await drag(340, -2 * column - 20);
  await release();
  await expectDays(['SUN', 'MON', 'TUE'], ['SAT', 'WED']);
  await expect.poll(() => left('SUN')).toBeCloseTo(thursday, 0);
  await drag(60, 2 * column + 20);
  await release();
  await expectDays(['FRI', 'SAT', 'SUN'], ['THU', 'MON']);

  // The columns brought in by a swipe are live, and Today still returns.
  await page.getByRole('button', { name: 'Go to today' }).click();
  await expectDays(['THU', 'FRI', 'SAT'], ['WED', 'SUN']);
  await expect.poll(() => left('THU')).toBeCloseTo(thursday, 0);
});
