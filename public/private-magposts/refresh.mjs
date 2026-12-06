// A confirmed Hive edit stays confirmed even if a preview cache cannot refresh.
export async function refreshPreview(url, author, permlink) {
  for (const delay of [0, 1800, 4000, 8000]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    try {
      const response = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ author, permlink }), credentials: "omit",
        signal: AbortSignal.timeout(7000), keepalive: true,
      });
      if (response.ok) return true;
      if (![409, 429, 503].includes(response.status) && response.status < 500) break;
    } catch { /* Retry transient network failures. */ }
  }
  return false;
}
