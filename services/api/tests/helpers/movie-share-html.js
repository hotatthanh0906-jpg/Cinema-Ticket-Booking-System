export function decodeHtml(value) {
  return value
    .replace(/&quot;|&#34;|&#x22;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&lt;|&#60;|&#x3c;/gi, '<')
    .replace(/&gt;|&#62;|&#x3e;/gi, '>')
    .replace(/&amp;|&#38;|&#x26;/gi, '&');
}

export function parseAttributes(tag) {
  const attrs = {};
  for (const match of tag.matchAll(
    /([a-zA-Z0-9:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g,
  )) {
    attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return attrs;
}

export function getMetaContent(html, key, attr = 'property') {
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = parseAttributes(match[0]);
    if (attrs[attr] === key) return attrs.content;
  }
  return undefined;
}

export function getLinkHref(html, rel) {
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = parseAttributes(match[0]);
    if (attrs.rel === rel) return attrs.href;
  }
  return undefined;
}

export function getAnchorHrefs(html) {
  return [...html.matchAll(/<a\b[^>]*>/gi)]
    .map((match) => parseAttributes(match[0]).href)
    .filter((href) => href !== undefined);
}

export function hasLiveEventAttribute(html) {
  for (const match of html.matchAll(/<[a-zA-Z][^>]*>/g)) {
    const attrs = parseAttributes(match[0]);
    if (Object.keys(attrs).some((name) => /^on[a-z]+$/i.test(name))) {
      return true;
    }
  }
  return false;
}
