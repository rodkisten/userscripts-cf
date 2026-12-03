import { operation as aboutAccountQuery } from "@/userscripts/x2/shared/api/operations/about-account-query.js";
import { operation as blueVerifiedFollowers } from "@/userscripts/x2/shared/api/operations/blue-verified-followers.js";
import { operation as bookmarks } from "@/userscripts/x2/shared/api/operations/bookmarks.js";
import { operation as communityQuery } from "@/userscripts/x2/shared/api/operations/community-query.js";
import { operation as communityTweetsTimeline } from "@/userscripts/x2/shared/api/operations/community-tweets-timeline.js";
import { operation as followers } from "@/userscripts/x2/shared/api/operations/followers.js";
import { operation as following } from "@/userscripts/x2/shared/api/operations/following.js";
import { operation as genericTimelineById } from "@/userscripts/x2/shared/api/operations/generic-timeline-by-id.js";
import { operation as listLatestTweetsTimeline } from "@/userscripts/x2/shared/api/operations/list-latest-tweets-timeline.js";
import { operation as listMembers } from "@/userscripts/x2/shared/api/operations/list-members.js";
import { operation as retweeters } from "@/userscripts/x2/shared/api/operations/retweeters.js";
import { operation as searchTimeline } from "@/userscripts/x2/shared/api/operations/search-timeline.js";
import { operation as tweetDetail } from "@/userscripts/x2/shared/api/operations/tweet-detail.js";
import { operation as userByRestId } from "@/userscripts/x2/shared/api/operations/user-by-rest-id.js";
import { operation as userByScreenName } from "@/userscripts/x2/shared/api/operations/user-by-screen-name.js";
import { operation as userCreatorSubscriptions } from "@/userscripts/x2/shared/api/operations/user-creator-subscriptions.js";
import { operation as userMedia } from "@/userscripts/x2/shared/api/operations/user-media.js";
import { operation as userTweets } from "@/userscripts/x2/shared/api/operations/user-tweets.js";
import { operation as userTweetsAndReplies } from "@/userscripts/x2/shared/api/operations/user-tweets-and-replies.js";
import { operation as usersByRestIds } from "@/userscripts/x2/shared/api/operations/users-by-rest-ids.js";
import { operation as membersSliceTimeline_Query } from "@/userscripts/x2/shared/api/operations/members-slice-timeline-query.js";
import { operation as moderatorsSliceTimeline_Query } from "@/userscripts/x2/shared/api/operations/moderators-slice-timeline-query.js";

/** Named operation registry; each definition lives in one file. */
export const operations = {
  AboutAccountQuery: aboutAccountQuery,
  BlueVerifiedFollowers: blueVerifiedFollowers,
  Bookmarks: bookmarks,
  CommunityQuery: communityQuery,
  CommunityTweetsTimeline: communityTweetsTimeline,
  Followers: followers,
  Following: following,
  GenericTimelineById: genericTimelineById,
  ListLatestTweetsTimeline: listLatestTweetsTimeline,
  ListMembers: listMembers,
  Retweeters: retweeters,
  SearchTimeline: searchTimeline,
  TweetDetail: tweetDetail,
  UserByRestId: userByRestId,
  UserByScreenName: userByScreenName,
  UserCreatorSubscriptions: userCreatorSubscriptions,
  UserMedia: userMedia,
  UserTweets: userTweets,
  UserTweetsAndReplies: userTweetsAndReplies,
  UsersByRestIds: usersByRestIds,
  membersSliceTimeline_Query: membersSliceTimeline_Query,
  moderatorsSliceTimeline_Query: moderatorsSliceTimeline_Query,
} as const;
