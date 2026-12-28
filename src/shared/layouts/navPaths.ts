/**
 * Path matching for the sidebar. Kept JSX-free so it can be tested directly.
 */

export interface NavRoute {
  label: string;
  href?: string;
  children?: { label: string; href: string }[];
}

/**
 * Checks whether a pathname matches a route exactly or is a real sub-path of it
 * (for example, `/pos` must not match `/pos-old`).
 *
 * @param pathname - Current pathname.
 * @param href - Route path to match.
 * @returns True when active.
 */
export const isPathActive = (pathname: string | null, href: string): boolean =>
  pathname === href || !!pathname?.startsWith(href + '/');

/**
 * Checks whether a child navigation link is active. When a child points at the
 * parent itself (for example, an overview linking to `/inventory`), require an
 * exact match so the submenu page does not also highlight the overview.
 *
 * @param pathname - Current pathname.
 * @param childHref - Child route path.
 * @param parentHref - Parent route path when different from the child.
 * @returns True when active.
 */
export const isChildPathActive = (
  pathname: string | null,
  childHref: string,
  parentHref?: string,
): boolean =>
  parentHref && childHref === parentHref
    ? pathname === childHref
    : isPathActive(pathname, childHref);

/**
 * Builds the header title for the current route from parent and child navigation labels
 * (for example, the UI title `Pengaturan · Cabang`).
 *
 * @param pathname - Current pathname.
 * @param routes - Navigation route definitions.
 * @returns Formatted page title.
 */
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
