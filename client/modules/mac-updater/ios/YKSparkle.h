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

/// Loads Sparkle and starts its scheduled checks. Called once, at launch.
+ (void)start;

/// A check the person asked for: Sparkle's own window says what it found.
+ (void)checkForUpdates;

@end

NS_ASSUME_NONNULL_END
