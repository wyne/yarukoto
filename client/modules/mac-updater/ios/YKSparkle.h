#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/**
 * The Sparkle updater, in the release builds that carry it. See YKSparkle.m.
 *
 * Main thread only. Everything is a no-op off the Mac and in builds without
 * Sparkle, which is every build but a release one.
 */
@interface YKSparkle : NSObject

/// True once Sparkle is loaded and its updater has started.
@property (class, readonly) BOOL available;

/**
 * The version a scheduled check found and the person hasn't installed or
 * skipped, or nil. The app shows it instead of Sparkle interrupting with a
 * window; `checkForUpdates` brings that window up. Kept across launches, so the
 * reminder doesn't wait a day for the next scheduled check.
 */
@property (class, readonly, nullable) NSString *pendingVersion;

/// Called with the new `pendingVersion` whenever it changes.
@property (class, nullable) void (^onPendingVersionChange)(NSString *_Nullable version);

/// Loads Sparkle and starts its scheduled checks. Called once, at launch.
+ (void)start;

/// A check the person asked for: Sparkle's own window says what it found, and
/// installs a pending update.
+ (void)checkForUpdates;

@end

NS_ASSUME_NONNULL_END
