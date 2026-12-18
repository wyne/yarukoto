#import "YKSparkle.h"

#import <TargetConditionals.h>
#import <os/log.h>

/*
 * Sparkle is a macOS framework, and a Mac Catalyst target can't link one. It can
 * load one, though: a Catalyst app is a Mac process, and dyld accepts a macOS
 * image in it. So the release build copies Sparkle.framework into the finished
 * app (scripts/sparkle.sh), and this loads it from there at launch and reaches
 * its classes by name, the way YKMacAppKit.m reaches AppKit's.
 *
 * The protocols below declare the few methods used, with Sparkle's real
 * signatures (SPUStandardUpdaterController.h and SPUUpdater.h). They describe
 * Sparkle; nothing here adopts them.
 *
 * Everything else is configured in the app's Info.plist, which the release build
 * writes: the feed, the public key updates are verified with, automatic checks,
 * and the installer launcher a sandboxed app needs. Sparkle reads those itself.
 *
 * A scheduled check that finds an update doesn't open Sparkle's window over
 * whatever the person is doing. It uses Sparkle's gentle reminders instead: the
 * delegate below takes the update, and the app shows an Update button in the
 * sidebar and a card in Settings (`pendingVersion`). Either one calls
 * `checkForUpdates`, which brings Sparkle's window up to install it. A check the
 * person starts themselves always shows the window straight away.
 */

#if TARGET_OS_MACCATALYST

@protocol YKSPUUpdater <NSObject>
- (BOOL)startUpdater:(NSError *__autoreleasing *)error;
@end

/// SUAppcastItem
@protocol YKSUAppcastItem <NSObject>
@property (nonatomic, copy, readonly) NSString *displayVersionString;
@end

/// SPUUserUpdateChoice
static const NSInteger YKUserUpdateChoiceSkip = 0;

static NSString *const YKPendingVersionKey = @"YarukotoPendingUpdateVersion";

@protocol YKSPUStandardUpdaterController <NSObject>
- (instancetype)initWithStartingUpdater:(BOOL)startUpdater
                        updaterDelegate:(nullable id)updaterDelegate
                     userDriverDelegate:(nullable id)userDriverDelegate;
@property (nonatomic, readonly) id<YKSPUUpdater> updater;
- (void)checkForUpdates:(nullable id)sender;
@end

static id<YKSPUStandardUpdaterController> sController;
static void (^sOnPendingVersionChange)(NSString *_Nullable);

/**
 * Both of Sparkle's delegates: SPUUpdaterDelegate and
 * SPUStandardUserDriverDelegate. Sparkle asks with respondsToSelector:, so the
 * methods only need Sparkle's selectors. It holds its delegates weakly; this one
 * is kept in sDelegate.
 */
@interface YKSparkleDelegate : NSObject
@end

static YKSparkleDelegate *sDelegate;

static void SetPendingVersion(NSString *_Nullable version)
{
  NSUserDefaults *defaults = NSUserDefaults.standardUserDefaults;
  NSString *current = [defaults stringForKey:YKPendingVersionKey];
  if (version == current || [version isEqualToString:current]) return;
  if (version) {
    [defaults setObject:version forKey:YKPendingVersionKey];
  } else {
    [defaults removeObjectForKey:YKPendingVersionKey];
  }
  if (sOnPendingVersionChange) sOnPendingVersionChange(version);
}

@implementation YKSparkleDelegate

#pragma mark SPUStandardUserDriverDelegate

- (BOOL)supportsGentleScheduledUpdateReminders
{
  return YES;
}

/// A scheduled check's update waits for the person: the app shows it.
- (BOOL)standardUserDriverShouldHandleShowingScheduledUpdate:(id)update andInImmediateFocus:(BOOL)immediateFocus
{
  return NO;
}

/// Every update shown, by the app or by Sparkle, is pending until it's installed or skipped.
- (void)standardUserDriverWillHandleShowingUpdate:(BOOL)handleShowingUpdate
                                        forUpdate:(id<YKSUAppcastItem>)update
                                            state:(id)state
{
  SetPendingVersion(update.displayVersionString);
}

#pragma mark SPUUpdaterDelegate

/// Skipping says "not this one"; dismissing only "not now", so the button stays.
- (void)updater:(id)updater userDidMakeChoice:(NSInteger)choice forUpdate:(id)updateItem state:(id)state
{
  if (choice == YKUserUpdateChoiceSkip) SetPendingVersion(nil);
}

/// Already current, perhaps because the update was installed some other way.
- (void)updaterDidNotFindUpdate:(id)updater error:(NSError *)error
{
  SetPendingVersion(nil);
}

@end

static os_log_t Log(void)
{
  static os_log_t log;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    log = os_log_create("com.wyne.yarukoto", "updater");
  });
  return log;
}

#endif

@implementation YKSparkle

+ (BOOL)available
{
#if TARGET_OS_MACCATALYST
  return sController != nil;
#else
  return NO;
#endif
}

+ (nullable NSString *)pendingVersion
{
#if TARGET_OS_MACCATALYST
  if (!sController) return nil;
  return [NSUserDefaults.standardUserDefaults stringForKey:YKPendingVersionKey];
#else
  return nil;
#endif
}

+ (void (^)(NSString *_Nullable))onPendingVersionChange
{
#if TARGET_OS_MACCATALYST
  return sOnPendingVersionChange;
#else
  return nil;
#endif
}

+ (void)setOnPendingVersionChange:(void (^)(NSString *_Nullable))handler
{
#if TARGET_OS_MACCATALYST
  sOnPendingVersionChange = [handler copy];
#endif
}

+ (void)start
{
#if TARGET_OS_MACCATALYST
  if (sController) return;
  NSBundle *main = NSBundle.mainBundle;
  // Without a feed there is nothing to check, and Sparkle would say so in an
  // alert. A development build has neither the feed nor the framework.
  if (![main objectForInfoDictionaryKey:@"SUFeedURL"]) return;

  NSString *path = [main.privateFrameworksPath stringByAppendingPathComponent:@"Sparkle.framework"];
  NSBundle *sparkle = [NSBundle bundleWithPath:path];
  NSError *error = nil;
  if (!sparkle || ![sparkle loadAndReturnError:&error]) {
    os_log_error(Log(), "Couldn't load Sparkle: %{public}@", error ?: path);
    return;
  }
  Class controllerClass = NSClassFromString(@"SPUStandardUpdaterController");
  if (!controllerClass) {
    os_log_error(Log(), "Sparkle loaded without SPUStandardUpdaterController");
    return;
  }
  // A version kept from an earlier launch is stale once it's the one running:
  // that update has been installed.
  NSString *running = [main objectForInfoDictionaryKey:@"CFBundleShortVersionString"];
  NSString *pending = [NSUserDefaults.standardUserDefaults stringForKey:YKPendingVersionKey];
  if (pending && [pending isEqualToString:running]) {
    [NSUserDefaults.standardUserDefaults removeObjectForKey:YKPendingVersionKey];
  }
  sDelegate = [YKSparkleDelegate new];
  // The controller owns the updater and its standard windows. It's created
  // unstarted and started here rather than by its initializer, which returns a
  // controller even when starting fails (a malformed key, a missing installer
  // service) and only logs it. Kept only once it has started, so a build whose
  // updater can't run falls back to the release page instead of a dead menu item.
  id<YKSPUStandardUpdaterController> controller =
      [(id<YKSPUStandardUpdaterController>)[controllerClass alloc] initWithStartingUpdater:NO
                                                                           updaterDelegate:sDelegate
                                                                        userDriverDelegate:sDelegate];
  if (![controller.updater startUpdater:&error]) {
    os_log_error(Log(), "Couldn't start Sparkle: %{public}@", error);
    return;
  }
  sController = controller;
#endif
}

+ (void)checkForUpdates
{
#if TARGET_OS_MACCATALYST
  // A scheduled check holding a pending update brings its window into focus; a
  // check already under way is left to finish, and Sparkle brings it forward.
  [sController checkForUpdates:nil];
#endif
}

@end
