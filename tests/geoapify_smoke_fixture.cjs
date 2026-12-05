const realFetch = globalThis.fetch;

globalThis.fetch = function fetchWithGeoapifyFixture(input, options) {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin !== "https://api.geoapify.com" || url.pathname !== "/v1/geocode/reverse") {
    return realFetch(input, options);
  }

  const params = url.searchParams;
  const matchesSmokeLocation = params.get("apiKey") === "local-ci-fixture"
    && params.get("lat") === "12.97"
    && params.get("lon") === "77.59"
    && params.get("type") === "city"
    && params.get("format") === "json";
  return Promise.resolve(matchesSmokeLocation
    ? Response.json({ results: [{ city: "Bengaluru" }] })
    : Response.json({ error: "Unexpected reverse geocoding request." }, { status: 400 }));
};
