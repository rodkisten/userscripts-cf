/** Native X DOM contracts shared across features. */
export const selectors = {
  "root": "[data-x2-root]",
  "listLinks": "a[href*='/lists/']",
  "autoText": "[dir='auto']",
  "listTitle": "[data-testid='primaryColumn'] h2",
  "homeLink": "[data-testid='AppTabBar_Home_Link']",
  "nav": "nav",
  "navigation": "nav[role='navigation']",
  "profileName": "[data-testid='primaryColumn'] [data-testid='UserName']",
  "article": "article"
} as const;
