#import <QuartzCore/QuartzCore.h>
#import <UIKit/UIKit.h>
#import <objc/runtime.h>

/**
 * Keeps UIKit's focus system from searching the window while it is being resized.
 *
 * When views come and go, UIKit looks for something to give keyboard focus to, and
 * with nothing focused it measures every view on screen to find it. That took longer
 * than everything else the sidebar does as it folds to its rail, and stopped the drag
 * for it. So for as long as the window's size is changing, the React surface says it
 * holds nothing to focus and the search ends at once.
 *
 * Only then: the rest of the time the surface answers as UIKit does, for keyboard
 * navigation and the accessibility features built on it. Mac only.
 */
@interface MacResizeFocus : NSObject
@end

/** How long after its last change of size a window counts as still being resized. */
static const CFTimeInterval kSettle = 0.3;
static CFTimeInterval lastResize = 0;

@implementation MacResizeFocus

+ (void)load
{
  if (!NSProcessInfo.processInfo.isMacCatalystApp) return;
  // AppKit's, by name: Catalyst has no header for it.
  [NSNotificationCenter.defaultCenter addObserverForName:@"NSWindowDidResizeNotification"
                                                  object:nil
                                                   queue:nil
                                              usingBlock:^(NSNotification *note) {
                                                lastResize = CACurrentMediaTime();
                                              }];
  Class surface = NSClassFromString(@"RCTSurfaceHostingView");
  SEL selector = @selector(focusItemContainer);
  Method original = class_getInstanceMethod(surface, selector);
  if (!original) return;
  id<UIFocusItemContainer> (*inherited)(id, SEL) = (void *)method_getImplementation(original);
  IMP replacement = imp_implementationWithBlock(^id<UIFocusItemContainer>(UIView *view) {
    if (CACurrentMediaTime() - lastResize < kSettle) return nil;
    return inherited(view, selector);
  });
  // Adds it to the surface alone; UIView's own is left as it is.
  class_addMethod(surface, selector, replacement, method_getTypeEncoding(original));
}

@end
