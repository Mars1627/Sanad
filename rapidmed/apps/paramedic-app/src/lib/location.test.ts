import { accuracyText, DEMO_POINTS, type GeolocationLike, POSITION_TIMEOUT_MS, whereAmI, whyNoPosition } from './location.js';

/** A stand-in for navigator.geolocation that answers once, as told. */
function geolocation(answer: { lat: number; lon: number; accuracy?: number } | { code: number }) {
  const asked: PositionOptions[] = [];
  const fake: GeolocationLike = {
    getCurrentPosition(success, failure, options) {
      asked.push(options);
      if ('code' in answer) failure({ code: answer.code });
      else success({ coords: { latitude: answer.lat, longitude: answer.lon, accuracy: answer.accuracy ?? null } });
    },
  };
  return { fake, asked };
}

describe('Where the crew is (US-03)', () => {
  it('uses the position the browser gives, with its accuracy', async () => {
    const { fake, asked } = geolocation({ lat: 30.0626, lon: 31.2497, accuracy: 35 });
    await expect(whereAmI(fake, true)).resolves.toEqual({ found: true, location: { lat: 30.0626, lon: 31.2497 }, accuracy_m: 35 });
    expect(asked[0]).toMatchObject({ timeout: POSITION_TIMEOUT_MS });
  });

  it('never puts a demo point in place of the position: it says why there is none', async () => {
    for (const code of [1, 2, 3]) {
      const answer = await whereAmI(geolocation({ code }).fake, true);
      expect(answer).toEqual({ found: false, reason: whyNoPosition(code) });
    }
    expect(whyNoPosition(1)).toContain('blocked');
    expect(whyNoPosition(3)).toContain('15 seconds');
  });

  it('explains a page opened over plain http from another device, without asking the browser', async () => {
    const { fake, asked } = geolocation({ lat: 1, lon: 2 });
    const answer = await whereAmI(fake, false);
    expect(answer.found).toBe(false);
    expect(!answer.found && answer.reason).toContain('https://');
    expect(asked).toHaveLength(0);
  });

  it('explains a browser with no location service', async () => {
    await expect(whereAmI(undefined, true)).resolves.toEqual({ found: false, reason: 'this browser cannot share its location' });
  });

  it('offers a demo point in each demo city, Cairo first', () => {
    expect(DEMO_POINTS.map((point) => point.id)).toEqual(['cairo', 'alexandria']);
  });

  it('describes the accuracy in metres or kilometres', () => {
    expect(accuracyText(35)).toBe('within about 40 m');
    expect(accuracyText(2400)).toBe('within about 2.4 km');
    expect(accuracyText(25_000)).toBe('within about 25 km');
    expect(accuracyText(null)).toBe('accuracy unknown');
  });
});
