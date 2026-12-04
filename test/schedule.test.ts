import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_SETTINGS, migrateSettings } from '../src/shared/catalog';
import { inQuietHours, msUntilQuietEnd } from '../src/shared/schedule';
import { makeT } from '../src/shared/i18n';

const at = (h: number, m = 0, s = 0) => new Date(2026, 11, 4, h, m, s);

describe('auto-refresh schedule', () => {
  it('defaults to 2 hours', () => {
    assert.equal(DEFAULT_SETTINGS.refreshMinutes, 120);
    assert.equal(migrateSettings({}).refreshMinutes, 120);
  });
  it('keeps a refresh interval the user already chose', () => {
    assert.equal(migrateSettings({ refreshMinutes: 30 }).refreshMinutes, 30);
  });
  it('is quiet from local midnight until 06:00 and active otherwise', () => {
    assert.equal(inQuietHours(at(0, 0, 0)), true);
    assert.equal(inQuietHours(at(3, 30)), true);
    assert.equal(inQuietHours(at(5, 59, 59)), true);
    assert.equal(inQuietHours(at(6, 0, 0)), false);
    assert.equal(inQuietHours(at(12)), false);
    assert.equal(inQuietHours(at(23, 59, 59)), false);
  });
  it('computes the time left until quiet hours end', () => {
    assert.equal(msUntilQuietEnd(at(4, 30)), 90 * 60_000);
    assert.equal(msUntilQuietEnd(at(0, 0, 0)), 6 * 3_600_000);
    assert.equal(msUntilQuietEnd(at(6, 0, 0)), 0);
    assert.equal(msUntilQuietEnd(at(15)), 0);
  });
  it('has hour labels and the quiet-hours note in both languages', () => {
    for (const lang of ['zh', 'en'] as const) {
      const t = makeT(lang);
      assert.notEqual(t('settings.refresh.hour', { n: 2 }), 'settings.refresh.hour');
      assert.match(t('settings.refresh.hour', { n: 2 }), /2/);
      assert.notEqual(t('settings.refresh.quiet'), 'settings.refresh.quiet');
    }
  });
});
