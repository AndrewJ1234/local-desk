function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** The search words when `url` is a DuckDuckGo, Google or Bing search page, else null. */
export function searchWords(url: string): string | null {
  const u = parse(url);
  if (!u) return null;
  const q = u.searchParams.get("q");
  if (q === null) return null;
  const host = u.hostname;
  if (host === "duckduckgo.com") return q;
  if (u.pathname !== "/search") return null;
  if (/^(www\.)?google\.[a-z.]+$/.test(host) || /^(www\.)?bing\.com$/.test(host)) return q;
  return null;
}

/** What the address field shows without focus: the search words, else the host without www. */
export function displayAddress(url: string): string {
  const words = searchWords(url);
  if (words !== null) return words;
  const u = parse(url);
  if (!u || u.href === "about:blank") return "";
  return u.hostname.replace(/^www\./, "");
}

/** https pages (WebKit refuses bad certificates) are secure; http is not; others get no seal. */
export function sealOf(url: string): "secure" | "insecure" | null {
  const protocol = parse(url)?.protocol;
  return protocol === "https:" ? "secure" : protocol === "http:" ? "insecure" : null;
}

/** The lowercased host of an http(s) page, else null. */
export function hostOf(url: string): string | null {
  const u = parse(url);
  return u && (u.protocol === "https:" || u.protocol === "http:") ? u.hostname.toLowerCase() : null;
}
