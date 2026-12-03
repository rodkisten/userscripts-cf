/** Native X list operations, isolated from RodX and deliberately fail-closed. */
export interface X2Http {
  request(
    url: RequestInfo | URL,
    options?: RequestInit & {
      timeoutMs?: number;
      transport?: "auto" | "gm" | "fetch";
      cacheMode?: "on" | "off";
    },
  ): Promise<Response>;
}

// GraphQL operation IDs used by this module.
// GQL_OPS_CODEGEN
export const GQL_OPS = {
  AboutAccountQuery: "TzOG2twZEfhr9KmClvVVqA/AboutAccountQuery",
  BlueVerifiedFollowers: "HP_mH6gi0qyrYpnRxVovew/BlueVerifiedFollowers",
  Bookmarks: "fjf5b5Lu82lYMSBRhppK2g/Bookmarks",
  CommunityQuery: "-ElI1vg3dYbttVMhBhGdLw/CommunityQuery",
  CommunityTweetsTimeline: "bKYFeT4aNUQDMHx4gyXIoQ/CommunityTweetsTimeline",
  Followers: "Xe3y9_ndZ9-RtWz8zd_wpg/Followers",
  Following: "eDqlbOS46zda8jDT8dEQ_Q/Following",
  GenericTimelineById: "UToImY30uYcerTaw8gu21w/GenericTimelineById",
  ListLatestTweetsTimeline: "UMc_lPEeKz_WiKSY8ZT7yw/ListLatestTweetsTimeline",
  ListMembers: "vgA6FHTOKJQ1rJ7iiHc0xw/ListMembers",
  Retweeters: "VzgCyBwfqzAvPjK2E4U2vA/Retweeters",
  SearchTimeline: "vLHjqbDv7TPFMBkIIO1nOA/SearchTimeline",
  TweetDetail: "dQDdKtt882nl-Km98FJGSQ/TweetDetail",
  UserByRestId: "mxaYWwt52eAb6OAzYHMVzg/UserByRestId",
  UserByScreenName: "AMIBMjtxEEATh4z8V9GtRg/UserByScreenName",
  UserCreatorSubscriptions: "mdZ9ngiV6niOd2neFHNDSA/UserCreatorSubscriptions",
  UserMedia: "iTSlWbsmD00dAE7Sk9xvIw/UserMedia",
  UserTweets: "D6z-FJI2pKuwEeYYxVIGbg/UserTweets",
  UserTweetsAndReplies: "FmuxExUC21Xn_C2NwtX5sQ/UserTweetsAndReplies",
  UsersByRestIds: "ubfbnAM4qTlMTOYleYhXSg/UsersByRestIds",
  membersSliceTimeline_Query: "woAp_YdzAdqnWDrqLTNpAw/membersSliceTimeline_Query",
  moderatorsSliceTimeline_Query: "0oYT9GRiWUhrz5xoqFE9uw/moderatorsSliceTimeline_Query",
};
// GQL_OPS_CODEGEN

export const GQL_URL = "https://x.com/i/api/graphql";

export const ARTICLE_FIELD_TOGGLES = {
  withArticleRichContentState: true,
  withArticlePlainText: false,
  withArticleSummaryText: true,
  withArticleVoiceOver: true,
  withGrokAnalyze: false,
  withDisallowedReplyControls: false,
};

export const GQL_FEATURES = {
  articles_preview_enabled: true,
  c9s_tweet_anatomy_moderator_badge_enabled: true,
  communities_web_enable_tweet_community_results_fetch: true,
  creator_subscriptions_quote_tweet_preview_enabled: false,
  creator_subscriptions_tweet_preview_api_enabled: true,
  freedom_of_speech_not_reach_fetch_enabled: true,
  graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
  longform_notetweets_consumption_enabled: true,
  longform_notetweets_inline_media_enabled: true,
  longform_notetweets_rich_text_read_enabled: true,
  responsive_web_edit_tweet_api_enabled: true,
  responsive_web_enhance_cards_enabled: false,
  responsive_web_graphql_exclude_directive_enabled: true,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  responsive_web_grok_community_note_auto_translation_is_enabled: false,
  responsive_web_graphql_timeline_navigation_enabled: true,
  responsive_web_grok_imagine_annotation_enabled: false,
  responsive_web_media_download_video_enabled: false,
  responsive_web_profile_redirect_enabled: true,
  responsive_web_twitter_article_tweet_consumption_enabled: true,
  rweb_tipjar_consumption_enabled: true,
  rweb_video_timestamps_enabled: true,
  standardized_nudges_misinfo: true,
  tweet_awards_web_tipping_enabled: false,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
  tweet_with_visibility_results_prefer_gql_media_interstitial_enabled: false,
  tweetypie_unmention_optimization_enabled: true,
  verified_phone_label_enabled: false,
  view_counts_everywhere_api_enabled: true,
  responsive_web_grok_analyze_button_fetch_trends_enabled: false,
  premium_content_api_read_enabled: false,
  profile_label_improvements_pcf_label_in_post_enabled: false,
  responsive_web_grok_share_attachment_enabled: false,
  responsive_web_grok_analyze_post_followups_enabled: false,
  responsive_web_grok_image_annotation_enabled: false,
  responsive_web_grok_analysis_button_from_backend: false,
  responsive_web_jetfuel_frame: false,
  rweb_video_screen_enabled: true,
  responsive_web_grok_show_grok_translated_post: true,
};

export type XQueryOperation = keyof typeof GQL_OPS;

export function buildQueryUrl(
  operation: XQueryOperation,
  variables: Record<string, unknown>,
  features: Record<string, boolean> = {},
  fieldToggles?: Record<string, boolean>,
  origin = location.origin,
): URL {
  const url = new URL(`/i/api/graphql/${GQL_OPS[operation]}`, origin);
  url.searchParams.set("variables", JSON.stringify(variables));
  url.searchParams.set("features", JSON.stringify({ ...GQL_FEATURES, ...features }));
  if (fieldToggles) url.searchParams.set("fieldToggles", JSON.stringify(fieldToggles));
  return url;
}

export async function queryX(
  http: X2Http,
  operation: XQueryOperation,
  variables: Record<string, unknown>,
  signal: AbortSignal,
  options: { features?: Record<string, boolean>; fieldToggles?: Record<string, boolean> } = {},
): Promise<unknown> {
  const token = csrf();
  if (!token) throw new Error("Cookie CSRF ct0 indisponível.");
  const response = await http.request(
    buildQueryUrl(operation, variables, options.features, options.fieldToggles),
    {
      method: "GET",
      credentials: "include",
      signal,
      timeoutMs: 15000,
      headers: {
        "x-csrf-token": token,
        "x-twitter-active-user": "yes",
        "x-twitter-auth-type": "OAuth2Session",
      },
    },
  );
  const data: unknown = await response.json();
  const error = responseError(data);
  if (!response.ok || error) throw new Error(error || `X HTTP ${response.status}`);
  return data;
}

export const LIST_ID = /^\d{1,30}$/;
export const HANDLE = /^[a-zA-Z0-9_]{1,15}$/;
export const LIST_ROUTE = /^\/(?:(?:i|[a-zA-Z0-9_]{1,15})\/)?lists\/(\d{1,30})(?:\/|$)/;
const API_ROOT = "/i/api/";
const GRAPHQL_ADD_ID = "vWPi0CTMoPFsjsL6W4IynQ"; // Historical X operation ID, subject to rotation.

export function listFromHref(href: string, origin: string): string | null {
  try {
    const url = new URL(href, origin);
    return url.origin === origin ? url.pathname.match(LIST_ROUTE)?.[1] || null : null;
  } catch {
    return null;
  }
}

export function profileFromPath(path: string): string | null {
  const match = path.match(/^\/([a-zA-Z0-9_]{1,15})(?:\/(?:with_replies|media|highlights|articles))?\/?$/);
  const reserved =
    /^(?:home|explore|search|i|messages|notifications|settings|lists|compose|login|signup|bookmarks|premium|communities|jobs)$/i;

  return match && !reserved.test(match[1]) ? match[1] : null;
}

export function searchHref(listId: string): string {
  if (!LIST_ID.test(listId)) {
    throw new Error("ID de lista inválido.");
  }

  return "/search?" + new URLSearchParams({ q: "list:" + listId, src: "typed_query", f: "live" });
}

function csrf(): string {
  const raw = document.cookie.match(/(?:^|;\s*)ct0=([^;]+)/)?.[1] || "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return "";
  }
}

function responseError(data: unknown): string {
  if (data && typeof data === "object" && "errors" in data && Array.isArray(data.errors)) {
    return data.errors
      .map((value: unknown) =>
        value && typeof value === "object" && "message" in value ? String(value.message) : "Erro GraphQL",
      )
      .join("; ");
  }
  return "";
}

export async function postAddMember(
  http: X2Http,
  listId: string,
  handle: string,
  signal: AbortSignal,
  userId = "",
): Promise<void> {
  if (!LIST_ID.test(listId) || !HANDLE.test(handle) || (userId && !LIST_ID.test(userId))) {
    throw new Error("Lista ou usuário inválido.");
  }
  const token = csrf();
  if (!token) {
    throw new Error("Cookie CSRF ct0 indisponível. Entre no X antes de adicionar.");
  }

  const graphql = Boolean(userId);
  const path = graphql
    ? `${API_ROOT}graphql/${GRAPHQL_ADD_ID}/ListAddMember`
    : `${API_ROOT}1.1/lists/members/create.json`;
  const features = {
    profile_label_improvements_pcf_label_in_post_enabled: false,
    responsive_web_profile_redirect_enabled: false,
    rweb_tipjar_consumption_enabled: false,
    verified_phone_label_enabled: false,
    responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
    responsive_web_graphql_timeline_navigation_enabled: true,
  };
  const body = graphql
    ? JSON.stringify({ variables: { listId, userId }, features, queryId: GRAPHQL_ADD_ID })
    : new URLSearchParams({ list_id: listId, screen_name: handle }).toString();
  const response = await http.request(new URL(path, location.origin), {
    method: "POST",
    credentials: "include",
    cacheMode: "off",
    timeoutMs: 15000,
    signal,
    headers: {
      "content-type": graphql ? "application/json" : "application/x-www-form-urlencoded",
      "x-csrf-token": token,
      "x-twitter-active-user": "yes",
      "x-twitter-auth-type": "OAuth2Session",
    },
    body,
  });
  const data: unknown = await response.json().catch(() => null);
  const error = responseError(data);
  if (!response.ok || error) {
    throw new Error(
      error ||
        `X HTTP ${response.status}. A sessão pode exigir o Bearer [REDACTED]; nenhuma alteração foi confirmada.`,
    );
  }
  if (!data || typeof data !== "object" || (graphql && !("data" in data))) {
    throw new Error("O X não confirmou a inclusão. Verifique a lista antes de repetir.");
  }
}
