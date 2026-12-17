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
 */

#if TARGET_OS_MACCATALYST

@protocol YKSPUUpdater <NSObject>
- (BOOL)startUpdater:(NSError *__autoreleasing *)error;
@end

@protocol YKSPUStandardUpdaterController <NSObject>
- (instancetype)initWithStartingUpdater:(BOOL)startUpdater
                        updaterDelegate:(nullable id)updaterDelegate
                     userDriverDelegate:(nullable id)userDriverDelegate;
@property (nonatomic, readonly) id<YKSPUUpdater> updater;
- (void)checkForUpdates:(nullable id)sender;
@end

static id<YKSPUStandardUpdaterController> sController;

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
  // The controller owns the updater and its standard windows. It's created
  // unstarted and started here rather than by its initializer, which returns a
  // controller even when starting fails (a malformed key, a missing installer
  // service) and only logs it. Kept only once it has started, so a build whose
  // updater can't run falls back to the release page instead of a dead menu item.
  id<YKSPUStandardUpdaterController> controller =
      [(id<YKSPUStandardUpdaterController>)[controllerClass alloc] initWithStartingUpdater:NO
                                                                           updaterDelegate:nil
                                                                        userDriverDelegate:nil];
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
  // A check already under way is left to finish; its window is already up or on
  // its way, and Sparkle brings it forward.
  [sController checkForUpdates:nil];
#endif
}

@end
