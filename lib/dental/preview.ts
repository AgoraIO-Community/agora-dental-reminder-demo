export function embeddedPreview() {
  return window.self !== window.top &&
    new URLSearchParams(window.location.search).get('embed') === 'true';
}

// EventSource cannot set custom headers. Propagate only the preview flag.
export function dentalEndpoint(endpoint: string) {
  return embeddedPreview() ? endpoint + '?embed=true' : endpoint;
}
