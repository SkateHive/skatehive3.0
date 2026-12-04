import { DefaultRenderer } from "@hiveio/content-renderer";
import DOMPurify from "isomorphic-dompurify";
import { APP_CONFIG } from "@/config/app.config";

// Keep decrypted content out of the normal renderer's shared caches and mention lookups.
// Legacy MagPosts mix HTML and Markdown, including inline <img> tags.
const renderer = new DefaultRenderer({
  baseUrl: "https://hive.blog/",
  breaks: true,
  skipSanitization: true,
  allowInsecureScriptTags: false,
  addNofollowToLinks: true,
  doNotShowImages: false,
  assetsWidth: 540,
  assetsHeight: 380,
  imageProxyFn: (url) => url,
  usertagUrlFn: (account) => `/user/${encodeURIComponent(account)}`,
  hashtagUrlFn: (tag) => `/blog/tag/${encodeURIComponent(tag)}`,
  isLinkSafeFn: () => true,
  addExternalCssClassToMatchingLinksFn: () => false,
  ipfsPrefix: `https://${APP_CONFIG.IPFS_GATEWAY}`,
});

export function privatePostHtml(markdown: string): string {
  return DOMPurify.sanitize(renderer.render(markdown), {
    ALLOWED_TAGS: ["a", "b", "blockquote", "br", "code", "del", "div", "em", "figcaption",
      "figure", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "li", "ol", "p",
      "pre", "s", "span", "strong", "sub", "sup", "table", "tbody", "td", "th", "thead",
      "tr", "u", "ul"],
    ALLOWED_ATTR: ["alt", "href", "src", "title"],
    ALLOW_DATA_ATTR: false,
  });
}
