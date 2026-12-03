import { operation as aboutAccountQuery } from "./about-account-query.js";
import { operation as blueVerifiedFollowers } from "./blue-verified-followers.js";
import { operation as bookmarks } from "./bookmarks.js";
import { operation as communityQuery } from "./community-query.js";
import { operation as communityTweetsTimeline } from "./community-tweets-timeline.js";
import { operation as followers } from "./followers.js";
import { operation as following } from "./following.js";
import { operation as genericTimelineById } from "./generic-timeline-by-id.js";
import { operation as listLatestTweetsTimeline } from "./list-latest-tweets-timeline.js";
import { operation as listMembers } from "./list-members.js";
import { operation as retweeters } from "./retweeters.js";
import { operation as searchTimeline } from "./search-timeline.js";
import { operation as tweetDetail } from "./tweet-detail.js";
import { operation as userByRestId } from "./user-by-rest-id.js";
import { operation as userByScreenName } from "./user-by-screen-name.js";
import { operation as userCreatorSubscriptions } from "./user-creator-subscriptions.js";
import { operation as userMedia } from "./user-media.js";
import { operation as userTweets } from "./user-tweets.js";
import { operation as userTweetsAndReplies } from "./user-tweets-and-replies.js";
import { operation as usersByRestIds } from "./users-by-rest-ids.js";
import { operation as membersSliceTimeline_Query } from "./members-slice-timeline-query.js";
import { operation as moderatorsSliceTimeline_Query } from "./moderators-slice-timeline-query.js";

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
