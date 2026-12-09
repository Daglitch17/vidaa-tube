"""Ad removal, after ReVanced's "Hide ads" and "Video ads" patches.

ReVanced (app/revanced/integrations/youtube/patches/components/AdsFilter.java) hides the Android app's
Litho components whose path names an ad ("ads_video_with_context", "statement_banner", "product_carousel",
"brand_video_shelf", "carousel_ad", ...), and its "Video ads" patch keeps the player from loading the ads
of a video. InnerTube's JSON names the same things with web renderer names: this filter removes them from
every reply before anything is read from it, and counts what it removed.

Video ads cannot reach the TV at all: the bridge hands it the plain audio and video streams, never the
player that would schedule an ad. The ad slots a player reply announces (adPlacements, playerAds, adSlots)
are counted as blocked all the same, so the status page tells what was avoided.
"""

import threading

# Renderers that are only ever an advert. (ReVanced's names, where it has one, in the comment.)
AD_RENDERERS = frozenset([
    "adSlotRenderer",                    # ads_video_with_context, carousel_ad
    "displayAdRenderer",
    "promotedVideoRenderer",             # ads_video_with_context
    "compactPromotedVideoRenderer",
    "promotedSparklesWebRenderer",
    "promotedSparklesTextSearchRenderer",
    "searchPyvRenderer",                 # "promoted video" at the top of a search
    "inFeedAdLayoutRenderer",
    "bannerPromoRenderer",               # hero_promo_image, primetime_promo
    "statementBannerRenderer",           # statement_banner
    "brandVideoShelfRenderer",           # brand_video_shelf
    "brandVideoSingletonRenderer",
    "mealbarPromoRenderer",              # watch_metadata_app_promo
    "movieOfferModuleRenderer",          # offer_module_root, movie_and_show_upsell_card
    "merchandiseShelfRenderer",          # product_carousel, products_in_video
    "productListItemRenderer",           # product_item
    "shoppingCarouselRenderer",
    "playerLegacyDesktopWatchAdsRenderer",
    "adActionInterstitialRenderer",      # _interstitial
    "actionCompanionAdRenderer",
    "companionAdRenderer",
    "linearAdSequenceRenderer",
    "instreamVideoAdRenderer",
])

# Fields of a player reply that schedule video ads.
PLAYER_AD_FIELDS = frozenset(["adPlacements", "playerAds", "adSlots", "adBreakHeartbeatParams"])

_MAX_DEPTH = 64


class AdStats(object):
    def __init__(self):
        self._lock = threading.Lock()
        self.renderers = 0      # ad cards and banners removed from lists
        self.video_ads = 0      # ad slots of the videos played

    def add(self, renderers=0, video_ads=0):
        with self._lock:
            self.renderers += renderers
            self.video_ads += video_ads

    def as_dict(self):
        with self._lock:
            return {"renderers": self.renderers, "videoAds": self.video_ads,
                    "total": self.renderers + self.video_ads}


_BOOKKEEPING = frozenset(["trackingParams", "clickTrackingParams", "loggingDirectives", "rendererContext"])


def _is_shell(value):
    """A dict left with nothing in it once its ad was removed ({"richItemRenderer": {"content": {}}})."""
    if not isinstance(value, dict):
        return False
    for key, inner in value.items():
        if key in _BOOKKEEPING:
            continue  # tracking fields do not make an item worth keeping on their own
        if isinstance(inner, dict):
            if not _is_shell(inner):
                return False
        elif inner not in (None, "", [], {}):
            return False
    return True


def strip_ads(node, depth=0):
    """Removes the ad renderers below node, in place. Returns the number removed."""
    if depth > _MAX_DEPTH:
        return 0
    removed = 0
    if isinstance(node, dict):
        for key in list(node.keys()):
            if key in AD_RENDERERS:
                del node[key]
                removed += 1
            else:
                removed += strip_ads(node[key], depth + 1)
    elif isinstance(node, list):
        kept = []
        for item in node:
            before = removed
            removed += strip_ads(item, depth + 1)
            if removed > before and _is_shell(item):
                continue  # the item held only an ad
            kept.append(item)
        node[:] = kept
    return removed


def count_video_ads(player_reply):
    """The ad slots a player reply announces (they are never played)."""
    total = 0
    for field in PLAYER_AD_FIELDS:
        value = player_reply.get(field) if isinstance(player_reply, dict) else None
        if isinstance(value, list):
            total += len(value)
        elif value:
            total += 1
    return total
