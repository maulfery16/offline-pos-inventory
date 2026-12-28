/**
 * Path matching for the sidebar. Kept JSX-free so it can be tested directly.
 */

export interface NavRoute {
  label: string;
  href?: string;
  children?: { label: string; href: string }[];
}

/** Exact match or a real sub-path — `/pos` must not match `/pos-old`. */
export const isPathActive = (pathname: string | null, href: string): boolean =>
  pathname === href || !!pathname?.startsWith(href + '/');

/**
 * Child links normally inherit their parent prefix. When a child points at the
 * parent itself (e.g. "Ringkasan" -> /inventory), it must match exactly so the
 * submenu page does not also highlight the overview.
 */
export const isChildPathActive = (
  pathname: string | null,
  childHref: string,
  parentHref?: string,
): boolean =>
  parentHref && childHref === parentHref
    ? pathname === childHref
    : isPathActive(pathname, childHref);

/** Header title: child routes carry their parent for context (e.g. UI title "Pengaturan · Cabang"). */
export const getPageTitle = (pathname: string | null, routes: NavRoute[]): string => {
  if (!pathname) return 'Beranda';
  for (const item of routes) {
    const child = item.children?.find(c =>
      isChildPathActive(pathname, c.href, item.href),
    );
    if (child) return `${item.label} · ${child.label}`;
    if (item.href && isPathActive(pathname, item.href)) return item.label;
  }
  return 'Beranda';
};
