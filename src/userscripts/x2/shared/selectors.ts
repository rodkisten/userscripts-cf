/** Native X DOM contracts shared across features. */
export const layoutHiddenAttribute = "data-x2-layout-hidden";

export const selectors = {
  root: "[data-x2-root]",
  listLinks: "a[href*='/lists/']",
  autoText: "[dir='auto']",
  listTitle: "[data-testid='primaryColumn'] h2",
  homeLink: "[data-testid='AppTabBar_Home_Link']",
  nav: "nav",
  navigation: "nav[role='navigation']",
  profileName: "[data-testid='primaryColumn'] [data-testid='UserName']",
  article: "article",
  recommendations: "[data-testid=\"UserRecommendations\"],[data-testid=\"whoToFollow\"]",
  sidebarHeadings: "aside h2,[role=\"complementary\"] [role=\"heading\"]",
  recommendationContainer: "section,[data-testid=\"UserRecommendations\"],[data-testid=\"whoToFollow\"]",
  grok: "a[href=\"/i/grok\"],a[href^=\"/i/grok/\"],a[href^=\"/i/grok-redirect\"],[data-testid=\"AppTabBar_Grok_Link\"],[data-testid=\"SideNav_Grok_Link\"],[data-testid=\"GrokDrawer\"],[data-testid=\"grokButton\"],[data-testid=\"grok\"],button[data-testid*=\"grok\" i],button[aria-label*=\"grok\" i],[role=\"button\"][aria-label*=\"grok\" i]",
  tweetText: "[data-testid=\"tweetText\"]",
  menuOptions: "[role=\"menuitem\"],[role=\"option\"]",
  promotedIndicator: "[data-testid=\"promotedIndicator\"]",
  inlineMore: "article[data-testid=\"tweet\"] [data-testid=\"tweet-text-show-more-link\"],article[data-testid=\"tweet\"] [data-testid=\"tweetText\"] :is(button,[role=\"button\"],a)",
  anchor: "a",
  profileNavigation: 'a[data-testid="AppTabBar_Profile_Link"][href],nav[role="navigation"] a[aria-label="Profile"][href],nav[role="navigation"] a[aria-label="Perfil"][href]',
  accountSwitcher: '[data-testid="SideNav_AccountSwitcher_Button"]',
  tweetLinks: 'article [data-testid="tweetText"] a[href]',
  layoutHidden: `[${layoutHiddenAttribute}]`,
} as const;
