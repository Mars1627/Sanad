import {
  COMPUTE_ROUTES_PATH,
  computeRoutesBody,
  FIELD_MASK,
  fetchRouteMatrix,
  fetchRoutesOneByOne,
  fetchTravelSeconds,
  parseComputeRoutes,
  parseDuration,
  parseRouteMatrix,
  ROUTE_MATRIX_PATH,
  ROUTES_FIELD_MASK,
  routeMatrixBody,
} from './routes-api.js';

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

describe('Google Routes computeRoutes, one call per hospital', () => {
  const options = { baseUrl: 'https://routes.example/', apiKey: 'k', timeoutMs: 1500 };

  it('sends one origin and one destination, driving with traffic', () => {
    expect(computeRoutesBody({ lat: 31.2, lon: 29.9 }, { lat: 31.21, lon: 29.94 })).toEqual({
      origin: { location: { latLng: { latitude: 31.2, longitude: 29.9 } } },
      destination: { location: { latLng: { latitude: 31.21, longitude: 29.94 } } },
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE',
    });
  });

  it('reads the first route, and null when Google found no route', () => {
    expect(parseComputeRoutes({ routes: [{ duration: '945s', distanceMeters: 5047 }, { duration: '1s' }] })).toBe(945);
    expect(parseComputeRoutes({})).toBeNull();
    expect(parseComputeRoutes({ routes: [] })).toBeNull();
    expect(() => parseComputeRoutes([])).toThrow();
  });

  it('asks for every hospital at once, in order, with the field mask and the key', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fake = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const destination = (JSON.parse(String(init.body)) as { destination: { location: { latLng: { latitude: number } } } }).destination;
      const latitude = destination.location.latLng.latitude;
      return new Response(JSON.stringify(latitude === 5 ? {} : { routes: [{ duration: `${latitude * 100}s` }] }), { status: 200 });
    };
    const result = await fetchRoutesOneByOne(fake, options, { lat: 1, lon: 2 }, [
      { lat: 3, lon: 4 },
      { lat: 5, lon: 6 },
      { lat: 7, lon: 8 },
    ]);
    expect(result).toEqual([300, null, 700]);
    expect(calls).toHaveLength(3);
    expect(calls.every((call) => call.url === `https://routes.example${COMPUTE_ROUTES_PATH}`)).toBe(true);
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers['x-goog-fieldmask']).toBe(ROUTES_FIELD_MASK);
    expect(headers['x-goog-api-key']).toBe('k');
  });

  it('fails as a whole when any one call fails, so the breaker counts it once', async () => {
    let n = 0;
    const fake = async () => {
      n += 1;
      return n === 2 ? new Response('denied', { status: 403 }) : new Response(JSON.stringify({ routes: [{ duration: '60s' }] }), { status: 200 });
    };
    await expect(fetchRoutesOneByOne(fake, options, { lat: 1, lon: 2 }, [{ lat: 3, lon: 4 }, { lat: 5, lon: 6 }])).rejects.toThrow('403');
  });

  it('uses the route matrix unless ROUTES_METHOD is "routes"', async () => {
    const urls: string[] = [];
    const fake = async (url: string) => {
      urls.push(url);
      return url.endsWith(ROUTE_MATRIX_PATH)
        ? new Response(JSON.stringify([{ status: {}, condition: 'ROUTE_EXISTS', duration: '60s' }]), { status: 200 })
        : new Response(JSON.stringify({ routes: [{ duration: '60s' }] }), { status: 200 });
    };
    await fetchTravelSeconds('matrix', fake, options, { lat: 1, lon: 2 }, [{ lat: 3, lon: 4 }]);
    await fetchTravelSeconds('routes', fake, options, { lat: 1, lon: 2 }, [{ lat: 3, lon: 4 }]);
    expect(urls).toEqual([`https://routes.example${ROUTE_MATRIX_PATH}`, `https://routes.example${COMPUTE_ROUTES_PATH}`]);
  });
});
