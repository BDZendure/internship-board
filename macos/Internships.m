#import <Cocoa/Cocoa.h>
#import "PortalLogins.m"
#import "Workday.m"
#import "BrowserSession.m"
#import "BrowserChannel.m"
#import "Screening.m"
#import "ResumeReader.m"
#import "ResumePicker.m"
#import <sys/file.h>
#import <unistd.h>
#import <WebKit/WebKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

static NSMenu *addMenu(NSString *name) {
    NSMenuItem *item = [NSApp.mainMenu addItemWithTitle:name action:NULL keyEquivalent:@""];
    item.submenu = [[NSMenu alloc] initWithTitle:name];
    return item.submenu;
}

static void addCommand(NSMenu *menu, NSString *title, SEL action, NSString *key) {
    [menu addItemWithTitle:title action:action keyEquivalent:key];
}

static void installMenus(void) {
    NSApp.mainMenu = [NSMenu new];
    NSMenu *app = addMenu(@"Internships");
    addCommand(app, @"About Internships", @selector(orderFrontStandardAboutPanel:), @"");
    addCommand(app, @"Settings…", @selector(showSettings:), @",");
    [app addItem:NSMenuItem.separatorItem];
    addCommand(app, @"Hide Internships", @selector(hide:), @"h");
    addCommand(app, @"Quit Internships", @selector(terminate:), @"q");
    NSMenu *file = addMenu(@"File");
    addCommand(file, @"Add Role…", @selector(newRole:), @"n");
    addCommand(file, @"Edit Queue…", @selector(editQueue:), @"");
    addCommand(file, @"Local Browser…", @selector(localBrowserPanel:), @"b");
    addCommand(file, @"Show Board in Finder", @selector(showBoard:), @"");
    [file addItem:NSMenuItem.separatorItem];
    addCommand(file, @"Close Window", @selector(performClose:), @"w");
    NSMenu *edit = addMenu(@"Edit");
    addCommand(edit, @"Undo", @selector(undo:), @"z");
    addCommand(edit, @"Redo", @selector(redo:), @"Z");
    [edit addItem:NSMenuItem.separatorItem];
    addCommand(edit, @"Cut", @selector(cut:), @"x");
    addCommand(edit, @"Copy", @selector(copy:), @"c");
    addCommand(edit, @"Paste", @selector(paste:), @"v");
    addCommand(edit, @"Select All", @selector(selectAll:), @"a");
    addCommand(edit, @"Find Roles", @selector(searchRoles:), @"f");
    NSMenu *view = addMenu(@"View");
    addCommand(view, @"Reload Board", @selector(reloadBoard:), @"r");
    addCommand(view, @"Actual Size", @selector(resetZoom:), @"0");
    addCommand(view, @"Zoom In", @selector(zoomIn:), @"=");
    addCommand(view, @"Zoom Out", @selector(zoomOut:), @"-");
    NSMenu *window = addMenu(@"Window");
    NSApp.windowsMenu = window;
    addCommand(window, @"Minimize", @selector(performMiniaturize:), @"m");
    addCommand(window, @"Zoom", @selector(performZoom:), @"");
    NSMenu *help = addMenu(@"Help");
    addCommand(help, @"Keyboard Shortcuts", @selector(showHelp:), @"/");
}

@interface BoardApp : NSObject <NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandlerWithReply>
@property(nonatomic, strong) NSWindow *window;
@property(nonatomic, strong) WKWebView *web;
@property(nonatomic, copy) NSURL *board;
@property(nonatomic,strong) NSMutableSet<WorkdayWindow *> *workdayWindows;
@property(nonatomic,strong) NSMutableDictionary<NSString *,BrowserSession *> *sessions;
@property(nonatomic,strong) BrowserChannel *channel;
@property(nonatomic) int attention;
@end

@implementation BoardApp
#include "BrowserController.inc"
- (void)alert:(NSString *)title detail:(NSString *)detail {
    NSAlert *a = [NSAlert new];
    a.messageText = title;
    a.informativeText = detail;
    [a addButtonWithTitle:@"OK"];
    [a runModal];
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)sender { return YES; }
- (BOOL)applicationSupportsSecureRestorableState:(NSApplication *)app { return YES; }

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    installMenus();
    NSBundle *bundle = NSBundle.mainBundle;
    NSURL *original = [NSURL fileURLWithPath:[bundle objectForInfoDictionaryKey:@"BoardPath"]];
    NSURL *adjacent = [bundle.bundleURL.URLByDeletingLastPathComponent URLByAppendingPathComponent:@"Internships.html"];
    self.board = [NSFileManager.defaultManager isReadableFileAtPath:original.path] ? original : adjacent;
    if (![NSFileManager.defaultManager isReadableFileAtPath:self.board.path]) {
        [self alert:@"The internship board is unavailable" detail:@"Keep Internships.html and its Application materials folder in the original outputs folder or beside this app. Then reopen Internships."];
        [NSApp terminate:nil];
        return;
    }
    NSRect screen = NSScreen.mainScreen.visibleFrame;
    NSRect frame = NSMakeRect(0, 0, MIN(1370, screen.size.width-50), MIN(860, screen.size.height-90));
    self.window = [[NSWindow alloc] initWithContentRect:frame
                                      styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskClosable|NSWindowStyleMaskResizable|NSWindowStyleMaskMiniaturizable
                                      backing:NSBackingStoreBuffered defer:NO];
    self.window.title = @"Internships";
    self.window.releasedWhenClosed = NO;
    self.window.contentMinSize = NSMakeSize(375, 440);
    [self.window center];
    [self.window setFrameAutosaveName:@"Board"];
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = WKWebsiteDataStore.defaultDataStore;
    WKUserScript *script = [[WKUserScript alloc] initWithSource:@"window.internshipsMac = true; window.internshipsTesla = true; window.internshipsUniversal = true;" injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES];
    [config.userContentController addUserScript:script];
    [config.userContentController addScriptMessageHandlerWithReply:self contentWorld:WKContentWorld.pageWorld name:@"boardAppearance"];
    [config.userContentController addScriptMessageHandlerWithReply:self contentWorld:WKContentWorld.pageWorld name:@"queueMirror"];
    [config.userContentController addScriptMessageHandlerWithReply:self contentWorld:WKContentWorld.pageWorld name:@"portalLogins"];
    [config.userContentController addScriptMessageHandlerWithReply:self contentWorld:WKContentWorld.pageWorld name:@"workdayWindow"];
    [config.userContentController addScriptMessageHandlerWithReply:self contentWorld:WKContentWorld.pageWorld name:@"resumePicker"];
    [config.userContentController addScriptMessageHandlerWithReply:self contentWorld:WKContentWorld.pageWorld name:@"resumeText"];
    [config.userContentController addScriptMessageHandlerWithReply:self contentWorld:WKContentWorld.pageWorld name:@"screening"];
    [config.userContentController addScriptMessageHandlerWithReply:self contentWorld:WKContentWorld.pageWorld name:@"localBrowser"];
    if(@available(macOS 14.0,*))config.preferences.inactiveSchedulingPolicy=WKInactiveSchedulingPolicyNone;
    self.window.delegate=self;
    self.channel=[BrowserChannel new];
    self.channel.folder=self.board.URLByDeletingLastPathComponent;
    self.sessions=[NSMutableDictionary dictionary];
    self.workdayWindows=[NSMutableSet set];
    self.web = [[WKWebView alloc] initWithFrame:frame configuration:config];
    self.web.navigationDelegate = self;
    self.web.UIDelegate = self;
    self.web.allowsBackForwardNavigationGestures = NO;
    self.window.contentView = self.web;
    [self.window makeKeyAndOrderFront:nil];
    [self.window makeFirstResponder:self.web];
    [NSApp activateIgnoringOtherApps:YES];
    [self loadBoard];
    [NSTimer scheduledTimerWithTimeInterval:1 repeats:YES block:^(NSTimer *timer){
        if([self.web.URL isEqual:self.board]) [self.web evaluateJavaScript:@"window.browserPulse?.()" completionHandler:nil];
    }];
}
// Only the bundled board may update this fixed, private queue snapshot.
// Serialize with daily imports and progress writes. Never block the UI on a busy lock.
- (void)userContentController:(WKUserContentController *)controller
      didReceiveScriptMessage:(WKScriptMessage *)message
                 replyHandler:(void (^)(id, NSString *))reply {
    NSURL *source = message.frameInfo.request.URL;
    if (message.webView != self.web || !message.frameInfo.isMainFrame || !source.isFileURL ||
        ![source.path isEqualToString:self.board.path] || ![message.body isKindOfClass:NSString.class]) {
        reply(nil, @"Invalid board");
        return;
    }
    if ([message.name isEqual:@"localBrowser"]) {
        [self browserMessage:message.body reply:reply];return;
    }
    if ([message.name isEqual:@"boardAppearance"]) {
        if ([message.body isEqual:@"system"]) self.window.appearance = nil;
        else if ([message.body isEqual:@"dark"]) self.window.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
        else if ([message.body isEqual:@"light"]) self.window.appearance = [NSAppearance appearanceNamed:NSAppearanceNameAqua];
        else { reply(nil, @"Unknown appearance"); return; }
        reply(@YES, nil);
        return;
    }
    if ([message.name isEqual:@"screening"]) {
        ScreeningFile(self.board.URLByDeletingLastPathComponent,message.body,reply);return;
    }
    if ([message.name isEqual:@"resumePicker"]) {
        if (![message.body isEqual:@"choose"]) { reply(nil, @"Invalid file request"); return; }
        ChooseResume(self.window, reply);
        return;
    }
    if ([message.name isEqual:@"resumeText"]) {
        NSString *encoded=message.body;
        dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{
            NSString *text=ResumeText(encoded);
            dispatch_async(dispatch_get_main_queue(),^{reply(text,text?nil:@"Could not read résumé");});
        });
        return;
    }
    // The dashboard can launch a separate window, never trigger its account buttons.
    if ([message.name isEqual:@"workdayWindow"]) {
        NSURL *job=[NSURL URLWithString:message.body];
        if (!PublicApplicationURL(job)) { reply(nil,@"Expected a public HTTPS job URL");return; }
        if(!PortalApplication(job)){[self browseListing:job];reply(@YES,nil);return;}
        for (WorkdayWindow *portal in self.workdayWindows) {
            if ([portal.job isEqual:job]) {
                [portal present];reply(@YES,nil);return;
            }
        }
        WorkdayWindow *portal=[WorkdayWindow new];
        [self.workdayWindows addObject:portal];
        __weak BoardApp *owner=self;
        portal.closed=^(WorkdayWindow *closed){[owner.workdayWindows removeObject:closed];};
        portal.profileSource=self.web;
        portal.boardURL=self.board;
        [portal show:job];
        reply(@YES,nil);return;
    }
    // No credentials go through the dashboard or its queue.
    if ([message.name isEqual:@"portalLogins"]) {
        if (![message.body isEqual:@"open"] || self.window.attachedSheet) {
            reply(nil, @"Cannot open login editor");
            return;
        }
        [[PortalLogins new] showFor:self.window];
        reply(@YES, nil);
        return;
    }
    if (![message.name isEqual:@"queueMirror"]) { reply(nil, @"Unknown message"); return; }
    NSData *data = [message.body dataUsingEncoding:NSUTF8StringEncoding];
    NSURL *directory = self.board.URLByDeletingLastPathComponent;
    NSURL *target = [directory URLByAppendingPathComponent:@".queue-mcp.json"];
    int fd = open(directory.fileSystemRepresentation, O_RDONLY | O_DIRECTORY);
    if (fd < 0 || flock(fd, LOCK_EX | LOCK_NB) != 0) {
        if (fd >= 0) close(fd);
        reply(nil, @"Board busy");
        return;
    }
    BOOL ok;
    if (!data.length) {
        ok = unlink(target.fileSystemRepresentation) == 0 || errno == ENOENT;
    } else {
        NSURL *temp = [directory URLByAppendingPathComponent:[@".queue-" stringByAppendingString:NSUUID.UUID.UUIDString]];
        int out = open(temp.fileSystemRepresentation, O_WRONLY | O_CREAT | O_EXCL, 0600);
        ok = NO;
        if (out >= 0) {
            NSFileHandle *file = [[NSFileHandle alloc] initWithFileDescriptor:out closeOnDealloc:YES];
            BOOL wrote = [file writeData:data error:nil];
            ok = [file closeAndReturnError:nil] && wrote &&
                 rename(temp.fileSystemRepresentation, target.fileSystemRepresentation) == 0;
            if (!ok) unlink(temp.fileSystemRepresentation);
        }
    }
    close(fd);
    reply(ok ? @YES : nil, ok ? nil : @"Cannot sync queue");
}
- (void)loadBoard {
    [self.web loadFileURL:self.board allowingReadAccessToURL:self.board.URLByDeletingLastPathComponent];
}
- (void)performBoardAction:(NSString *)script {
    if (self.window.attachedSheet) return;
    [self.window makeKeyAndOrderFront:nil];
    [self.web evaluateJavaScript:[@"if(!document.querySelector('dialog[open]')) " stringByAppendingString:script] completionHandler:nil];
}
- (void)reloadBoard:(id)sender {
    [self.web evaluateJavaScript:@"!document.querySelector('dialog[open]')" completionHandler:^(id ok, NSError *err) {
        if(err || [ok boolValue]) [self loadBoard];
        else NSBeep();
    }];
}
- (void)showSettings:(id)sender { [self performBoardAction:@"document.getElementById('settings').click()"]; }
- (void)showHelp:(id)sender { [self performBoardAction:@"keyboardHelp()"]; }
- (void)newRole:(id)sender { [self performBoardAction:@"document.getElementById('add').click()"]; }
- (void)localBrowserPanel:(id)sender { [self performBoardAction:@"browserPanel()"]; }
- (void)editQueue:(id)sender { [self performBoardAction:@"document.getElementById('queue').click()"]; }
- (void)searchRoles:(id)sender { [self performBoardAction:@"document.getElementById('search').focus()"]; }
- (void)showBoard:(id)sender { [NSWorkspace.sharedWorkspace activateFileViewerSelectingURLs:@[self.board]]; }
- (void)resetZoom:(id)sender { self.web.pageZoom = 1; }
- (void)zoomIn:(id)sender { self.web.pageZoom = MIN(1.8,self.web.pageZoom + 0.1); }
- (void)zoomOut:(id)sender { self.web.pageZoom = MAX(0.7,self.web.pageZoom - 0.1); }

// Keep the privileged board local. Open external links in isolated web views.
- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action
 decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    NSURL *url = action.request.URL;
    if (url.isFileURL && action.targetFrame.isMainFrame && [url.path isEqualToString:self.board.path]) {
        decisionHandler(WKNavigationActionPolicyAllow);
    } else if (action.shouldPerformDownload && [url.scheme isEqualToString:@"blob"] && action.sourceFrame.isMainFrame) {
        decisionHandler(WKNavigationActionPolicyDownload);
    } else {
        decisionHandler(WKNavigationActionPolicyCancel);
        if (action.navigationType == WKNavigationTypeLinkActivated && PublicApplicationURL(url))
            [self browseListing:url];
    }
}
- (void)webView:(WKWebView *)webView didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if(error.code != NSURLErrorCancelled && !webView.URL) [self alert:@"Could not load Internships" detail:error.localizedDescription];
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView { [self loadBoard]; }

- (void)webView:(WKWebView *)webView runOpenPanelWithParameters:(WKOpenPanelParameters *)parameters
 initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> *))done {
    NSOpenPanel *panel = NSOpenPanel.openPanel;
    panel.allowsMultipleSelection = NO;
    panel.canChooseDirectories = NO;
    panel.allowedContentTypes = @[UTTypePDF,UTTypeJSON];
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse result){
        done(result == NSModalResponseOK ? panel.URLs : nil);
    }];
}
- (void)webView:(WKWebView *)webView runJavaScriptConfirmPanelWithMessage:(NSString *)message
 initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(BOOL))done {
    NSAlert *a = [NSAlert new]; a.messageText = message;
    [a addButtonWithTitle:@"Continue"];[a addButtonWithTitle:@"Cancel"];
    [a beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse result){done(result == NSAlertFirstButtonReturn);}];
}
- (void)webView:(WKWebView *)webView navigationAction:(WKNavigationAction *)action didBecomeDownload:(WKDownload *)download {
    download.delegate = self;
}
- (void)download:(WKDownload *)download decideDestinationUsingResponse:(NSURLResponse *)response
 suggestedFilename:(NSString *)name completionHandler:(void (^)(NSURL *))done {
    NSArray *extensions = @[@"pdf",@"md",@"json"];
    if (![extensions containsObject:name.pathExtension.lowercaseString] || ![name.lastPathComponent isEqual:name] || [name hasPrefix:@"."]) {
        done(nil); [self alert:@"Could not save the file" detail:@"Use a PDF, Markdown or JSON filename."];return;
    }
#if SAMPLE_BOARD
    NSURL *dir = self.board.URLByDeletingLastPathComponent;
#else
    NSURL *dir = [NSFileManager.defaultManager URLsForDirectory:NSDownloadsDirectory inDomains:NSUserDomainMask].firstObject;
#endif
    NSURL *target = [dir URLByAppendingPathComponent:name];
    for(int n=1; [NSFileManager.defaultManager fileExistsAtPath:target.path]; n++) {
        NSString *unique = [NSString stringWithFormat:@"%@ (%d).%@",name.stringByDeletingPathExtension,n,name.pathExtension];
        target = [dir URLByAppendingPathComponent:unique];
    }
    done(target);
}
- (void)download:(WKDownload *)download didFailWithError:(NSError *)error resumeData:(NSData *)data {
    [self alert:@"Your file could not be saved to Downloads" detail:error.localizedDescription];
}
@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        NSApplication *application = NSApplication.sharedApplication;
        BoardApp *delegate = [BoardApp new];
        application.delegate = delegate;
        [application setActivationPolicy:NSApplicationActivationPolicyRegular];
        [application run];
    }
    return 0;
}
