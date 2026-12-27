export function destination(location) {
  const saved = location.state?.from;
  const path = saved?.pathname
    ? saved.pathname + (saved.search || "") + (saved.hash || "")
    : new URLSearchParams(location.search).get("next");
  if (!path?.startsWith("/") || path.startsWith("//") || path.includes("\\")) return "/";
  const url = new URL(path, window.location.origin);
  if (url.origin !== window.location.origin || !/^\/(student|tutor|tutors|browse)(\/|$)/.test(url.pathname)) return "/";
  return url.pathname + url.search + url.hash;
}
