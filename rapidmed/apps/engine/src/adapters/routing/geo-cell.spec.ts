import { distanceMetres } from '../../platform/geo.js';
import { toCell } from './geo-cell.js';

describe('toCell (1 km origin cells, ADR-004)', () => {
  it('gives every point of one cell the same key and middle', () => {
    const a = toCell({ lat: 31.20011, lon: 29.91871 });
    const b = toCell({ lat: 31.20012, lon: 29.91872 });
    expect(b).toEqual(a);
  });

  it('gives points about 2 km apart different cells', () => {
    expect(toCell({ lat: 31.2, lon: 29.9 }).key).not.toBe(toCell({ lat: 31.218, lon: 29.9 }).key);
    expect(toCell({ lat: 31.2, lon: 29.9 }).key).not.toBe(toCell({ lat: 31.2, lon: 29.921 }).key);
  });

  it('keeps the middle within about 0.71 km of any point in the cell', () => {
    let worst = 0;
    for (let i = 0; i < 2000; i++) {
      const point = { lat: 31.1 + Math.random() * 0.25, lon: 29.75 + Math.random() * 0.35 };
      worst = Math.max(worst, distanceMetres(point, toCell(point).center));
    }
    expect(worst).toBeLessThan(712);
  });
});
