import { findMigrationFiles } from './migrate.js';

describe('findMigrationFiles', () => {
  it('finds one schema file for each module and adapter that owns data (SAD Section 3.5)', async () => {
    const ids = (await findMigrationFiles()).map((file) => file.id);
    for (const owner of [
      'modules/access/',
      'modules/vitals/',
      'modules/reservation/',
      'modules/fleet/',
      'modules/notification/',
      'modules/breakglass-audit/',
      'adapters/routing/',
      'adapters/sanad-client/',
    ]) {
      expect(ids.some((id) => id.startsWith(owner))).toBe(true);
    }
  });

  it('keeps each module\'s files in name order', async () => {
    const ids = (await findMigrationFiles()).map((file) => file.id);
    const byOwner = new Map<string, string[]>();
    for (const id of ids) {
      const owner = id.slice(0, id.lastIndexOf('/'));
      byOwner.set(owner, [...(byOwner.get(owner) ?? []), id]);
    }
    for (const files of byOwner.values()) expect(files).toEqual([...files].sort());
  });
});
