// Read only the official app's open Usage limits pane and model picker.
// No UI actions, permission prompts, screen capture or chat traversal.
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>

static id attribute(AXUIElementRef element, CFStringRef key) {
    CFTypeRef result = NULL;
    if (AXUIElementCopyAttributeValue(element, key, &result) != kAXErrorSuccess) return nil;
    return CFBridgingRelease(result);
}

static NSString *stringAttr(AXUIElementRef element, CFStringRef key) {
    id value = attribute(element, key);
    return [value isKindOfClass:NSString.class] ? value : @"";
}

static void walk(AXUIElementRef element, BOOL limits, NSMutableArray *labels,
                 NSMutableDictionary *result, int depth, int *budget, NSTimeInterval deadline) {
    if (depth > 9 || --*budget < 0 || NSProcessInfo.processInfo.systemUptime > deadline) return;
    NSString *role = stringAttr(element, kAXRoleAttribute);
    if ([role isEqualToString:@"AXButton"] &&
        [stringAttr(element, kAXIdentifierAttribute) isEqualToString:@"tab_stop_model_selector"]) {
        NSString *label = stringAttr(element, kAXDescriptionAttribute);
        if (label.length < 100) result[@"selector"] = label;
        return;
    }
    if (limits && [role isEqualToString:@"AXStaticText"]) {
        NSString *label = stringAttr(element, kAXValueAttribute);
        if (label.length > 0 && label.length < 1024) [labels addObject:label];
        return;
    }
    // The sidebar and chat transcript are scroll areas. Never enter them.
    if (![role isEqualToString:@"AXWindow"] && ![role isEqualToString:@"AXGroup"] &&
        ![role isEqualToString:@"AXSplitGroup"] && !(limits && [role isEqualToString:@"AXScrollArea"])) return;
    NSArray *children = attribute(element, kAXChildrenAttribute);
    if (![children isKindOfClass:NSArray.class] || children.count > 100) return;
    for (id child in children) {
        if (*budget <= 0 || (!limits && result[@"selector"])) break;
        walk((__bridge AXUIElementRef)child, limits, labels, result, depth + 1, budget, deadline);
    }
}

static NSDictionary *readGemini(void) {
    NSArray *apps = [NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.google.GeminiMacOS"];
    if (apps.count != 1) return @{@"status": @"closed"};
    if (!AXIsProcessTrusted()) return @{@"status": @"permission"};
    NSRunningApplication *app = apps.firstObject;
    AXUIElementRef root = AXUIElementCreateApplication(app.processIdentifier);
    if (!root) return @{@"status": @"closed"};
    AXUIElementSetMessagingTimeout(root, 0.08);
    NSArray *windows = attribute(root, kAXWindowsAttribute);
    CFRelease(root);
    if (![windows isKindOfClass:NSArray.class]) return @{@"status": @"unavailable"};
    NSMutableDictionary *result = [@{@"status": @"open"} mutableCopy];
    int budget = 120;
    NSTimeInterval deadline = NSProcessInfo.processInfo.systemUptime + 0.30;
    for (id window in windows) {
        if (budget <= 0 || NSProcessInfo.processInfo.systemUptime > deadline) break;
        AXUIElementRef el = (__bridge AXUIElementRef)window;
        NSString *title = stringAttr(el, kAXTitleAttribute);
        BOOL limits = [@[@"用量限额", @"用量限制", @"用量上限", @"Usage limits", @"Usage Limits"] containsObject:title];
        if (!limits && ![title hasPrefix:@"Gemini"]) continue;
        NSMutableArray *labels = [NSMutableArray array];
        walk(el, limits, labels, result, 0, &budget, deadline);
        if (limits) result[@"limits"] = [labels componentsJoinedByString:@" "];
    }
    return result;
}

int tokpulse_gemini_window(char *output, size_t capacity) {
    @autoreleasepool {
        NSData *json = [NSJSONSerialization dataWithJSONObject:readGemini() options:0 error:nil];
        if (!json || json.length > capacity) return 0;
        memcpy(output, json.bytes, json.length);
        return (int)json.length;
    }
}
