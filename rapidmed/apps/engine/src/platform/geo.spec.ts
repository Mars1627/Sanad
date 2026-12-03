import { distanceMetres } from './geo.js';

describe('distanceMetres', () => {
  it('is zero for the same point', () => {
    expect(distanceMetres({ lat: 31.2, lon: 29.9 }, { lat: 31.2, lon: 29.9 })).toBe(0);
  });

  it('measures one degree of latitude as about 111 km', () => {
    expect(distanceMetres({ lat: 31, lon: 29.9 }, { lat: 32, lon: 29.9 })).toBeCloseTo(111_195, -2);
  });

  it('gives the same answer both ways', () => {
    const a = { lat: 31.2135, lon: 29.9443 };
    const b = { lat: 31.1975, lon: 29.9097 };
    expect(distanceMetres(a, b)).toBeCloseTo(distanceMetres(b, a), 6);
    // Hospital 1 to Hospital 2 in the demo data: about 3.7 km.
    expect(distanceMetres(a, b)).toBeGreaterThan(3_700);
    expect(distanceMetres(a, b)).toBeLessThan(3_800);
  });
});
