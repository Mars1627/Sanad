import { FIELD_MASK, fetchRouteMatrix, parseDuration, parseRouteMatrix, ROUTE_MATRIX_PATH, routeMatrixBody } from './routes-api.js';

describe('Google Routes route matrix', () => {
  it('sends one origin and the destinations as latLng waypoints, driving with traffic', () => {
    expect(routeMatrixBody({ lat: 31.2, lon: 29.9 }, [{ lat: 31.21, lon: 29.94 }])).toEqual({
      origins: [{ waypoint: { location: { latLng: { latitude: 31.2, longitude: 29.9 } } } }],
      destinations: [{ waypoint: { location: { latLng: { latitude: 31.21, longitude: 29.94 } } } }],
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE',
    });
  });

  it('reads durations like "343s" and "3.5s"', () => {
    expect(parseDuration('343s')).toBe(343);
    expect(parseDuration('3.5s')).toBe(4);
    expect(parseDuration('343')).toBeNull();
    expect(parseDuration(undefined)).toBeNull();
  });

  it('matches elements by destinationIndex, treats a missing index as 0, and skips failed elements', () => {
    const answer = [
      { destinationIndex: 2, status: {}, condition: 'ROUTE_EXISTS', duration: '300s' },
      { status: {}, condition: 'ROUTE_EXISTS', duration: '100s' }, // index 0 left out, as proto3 JSON does
      { destinationIndex: 1, status: { code: 5 }, duration: '200s' }, // error status
      { destinationIndex: 3, status: {}, condition: 'ROUTE_NOT_FOUND' },
      { destinationIndex: 9, status: {}, condition: 'ROUTE_EXISTS', duration: '1s' }, // out of range
    ];
    expect(parseRouteMatrix(answer, 4)).toEqual([100, null, 300, null]);
  });

  it('rejects an answer that is not a list', () => {
    expect(() => parseRouteMatrix({ error: 'x' }, 1)).toThrow();
  });

  it('calls the right path with the field mask, and the API key only when there is one', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fake = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify([{ status: {}, condition: 'ROUTE_EXISTS', duration: '60s' }]), { status: 200 });
    };
    const result = await fetchRouteMatrix(fake, { baseUrl: 'http://maps/', apiKey: null, timeoutMs: 1500 }, { lat: 1, lon: 2 }, [{ lat: 3, lon: 4 }]);
    expect(result).toEqual([60]);
    expect(calls[0]!.url).toBe(`http://maps${ROUTE_MATRIX_PATH}`);
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers['x-goog-fieldmask']).toBe(FIELD_MASK);
    expect(FIELD_MASK).toContain('status');
    expect(headers['x-goog-api-key']).toBeUndefined();

    await fetchRouteMatrix(fake, { baseUrl: 'http://maps', apiKey: 'k', timeoutMs: 1500 }, { lat: 1, lon: 2 }, [{ lat: 3, lon: 4 }]);
    expect((calls[1]!.init.headers as Record<string, string>)['x-goog-api-key']).toBe('k');
  });

  it('fails on a non-2xx answer', async () => {
    const fake = async () => new Response('busy', { status: 503 });
    await expect(fetchRouteMatrix(fake, { baseUrl: 'http://maps', apiKey: null, timeoutMs: 1500 }, { lat: 1, lon: 2 }, [{ lat: 3, lon: 4 }])).rejects.toThrow('503');
  });
});
