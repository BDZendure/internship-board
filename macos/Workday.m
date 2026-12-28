#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

// Only the employer's HTTPS Workday careers tenant may host this window.
static BOOL WorkdayOrigin(NSURL *url) {
    NSString *host=url.host.lowercaseString;
    return [url.scheme.lowercaseString isEqual:@"https"] && !url.port && !url.user && !url.password &&
        host.length && [host rangeOfString:@"^[a-z0-9-]+[.]wd[0-9]+[.]myworkdayjobs[.]com$" options:NSRegularExpressionSearch].location!=NSNotFound;
}
static BOOL WorkdayApplication(NSURL *url) {
    return WorkdayOrigin(url) && !url.query && !url.fragment &&
        [url.path rangeOfString:@"^/([^/]+/)?[^/]+/job/[^/]+(/[^/]+)*$" options:NSRegularExpressionSearch].location!=NSNotFound;
}

#include "WorkdayRoute.inc"
// Browsing never grants a page access to the dashboard or permission to fill.
// The board supplies the original URL. Reject local address literals and
// reserved local names even when a portal redirects or opens a new window.
static BOOL PublicApplicationURL(NSURL *url) {
    NSString *host=url.host.lowercaseString;
    if(![url.scheme.lowercaseString isEqual:@"https"]||url.absoluteString.length>8192||
       !host.length||host.length>253||url.user||url.password||(url.port&&url.port.integerValue!=443))return NO;
    NSString *dns=@"^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?[.])+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$";
    if([host rangeOfString:dns options:NSRegularExpressionSearch].location==NSNotFound)return NO;
    for(NSString *suffix in @[@"local",@"localhost",@"internal",@"home.arpa"]){
        if([host isEqual:suffix]||[host hasSuffix:[@"." stringByAppendingString:suffix]])return NO;
    }
    return YES;
}

static BOOL PortalApplication(NSURL *url){
    if(WorkdayApplication(url))return YES;
    if(![url.scheme.lowercaseString isEqual:@"https"]||url.port||url.user||url.password||url.query||url.fragment)return NO;
    NSString *host=url.host.lowercaseString;
    NSDictionary *paths=@{@"www.tesla.com":@"^/careers/search/job/apply/[1-9][0-9]{4,8}$",
                          @"jobs.lever.co":@"^/[-a-zA-Z0-9_.]+/[-a-zA-Z0-9]+(/apply)?/?$",
                          @"jobs.ashbyhq.com":@"^/[-a-zA-Z0-9_.]+/[-a-zA-Z0-9]+(/application)?/?$",
                          @"boards.greenhouse.io":@"^/[-a-zA-Z0-9_.]+/jobs/[0-9]+/?$",
                          @"job-boards.greenhouse.io":@"^/[-a-zA-Z0-9_.]+/jobs/[0-9]+/?$"};
    NSString *pattern=host.length?paths[host]:nil;
    return pattern&&url.path.length&&[url.path rangeOfString:pattern options:NSRegularExpressionSearch].location!=NSNotFound;
}

// The remote window has no board message handlers or file access. The native
// toolbar and the session-bound Workday actions use an isolated content world.
@interface WorkdayWindow : NSObject <NSWindowDelegate, WKNavigationDelegate, WKUIDelegate>
@property(nonatomic,strong) NSWindow *window;
@property(nonatomic,strong) WKWebView *web;
@property(nonatomic,strong) NSURL *job,*approvedURL;
@property(nonatomic,strong) NSTextField *hostLabel;
@property(nonatomic) BOOL browseOnly;
@property(nonatomic,copy) NSArray<NSButton *> *savedControls;
@property(nonatomic,strong) NSTextField *status;
@property(nonatomic,strong) NSButton *signIn, *create, *fill, *attach, *transcript;
@property(nonatomic,copy) NSString *taskID;
@property(nonatomic,weak) WKWebView *profileSource;
@property(nonatomic,copy) NSURL *boardURL;
@property(nonatomic,copy) void (^closed)(WorkdayWindow *);
- (void)present;
- (void)show:(NSURL *)job background:(BOOL)background;
@property(nonatomic) BOOL busy;
@property(nonatomic) NSUInteger generation;
@end

@implementation WorkdayWindow
- (void)present {
    if(self.window.miniaturized)[self.window deminiaturize:nil];
    [self.window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
}
- (void)show:(NSURL *)job { [self show:job background:NO]; }
- (void)show:(NSURL *)job background:(BOOL)background {
    if(!PublicApplicationURL(job))return;
    self.job=job;
    NSRect screen=NSScreen.mainScreen.visibleFrame;
    NSRect bounds=NSMakeRect(0,0,MIN(1120,screen.size.width-48),MIN(850,screen.size.height-95));
    self.window=[[NSWindow alloc] initWithContentRect:bounds styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskClosable|NSWindowStyleMaskResizable|NSWindowStyleMaskMiniaturizable backing:NSBackingStoreBuffered defer:NO];
    self.window.title=[(WorkdayOrigin(job)?@"Workday • ":@"Application • ") stringByAppendingString:job.host];
    self.window.delegate=self; self.window.releasedWhenClosed=NO;
    NSView *content=self.window.contentView;
    self.hostLabel=[NSTextField labelWithString:job.host];
    NSTextField *host=self.hostLabel;
    host.font=[NSFont boldSystemFontOfSize:14];
    host.lineBreakMode=NSLineBreakByTruncatingMiddle;
    host.autoresizingMask=NSViewWidthSizable|NSViewMinYMargin;
    [content addSubview:host];
    self.signIn=[NSButton buttonWithTitle:@"Sign in" target:self action:@selector(useLogin:)];
    self.create=[NSButton buttonWithTitle:@"Create account" target:self action:@selector(useLogin:)];
    NSButton *edit=[NSButton buttonWithTitle:@"Edit login…" target:self action:@selector(editLogin:)];
    self.fill=[NSButton buttonWithTitle:@"Fill profile…" target:self action:@selector(fillProfile:)];
    self.attach=[NSButton buttonWithTitle:@"Attach résumé" target:self action:@selector(attachDocument:)];
    self.attach.toolTip=@"Select your saved PDF in this queued application’s résumé field. The site may upload it immediately.";
    self.transcript=[NSButton buttonWithTitle:@"Attach transcript" target:self action:@selector(attachDocument:)];
    self.transcript.toolTip=@"Select the transcript PDF from Documents. The employer may receive it immediately.";
    CGFloat right=bounds.size.width-12;
    self.savedControls=WorkdayApplication(job)?
        @[self.create,self.signIn,edit,self.fill,self.transcript,self.attach]:@[self.transcript,self.attach];
    for(NSButton *btn in self.savedControls){
        btn.hidden=self.browseOnly;
        [btn sizeToFit]; CGFloat width=btn.frame.size.width+12;right-=width;
        btn.frame=NSMakeRect(right,bounds.size.height-37,width,32);right-=4;
        btn.autoresizingMask=NSViewMinXMargin|NSViewMinYMargin;
        [content addSubview:btn];
    }
    self.window.contentMinSize=NSMakeSize(MAX(730,bounds.size.width-right+180),440);
    host.frame=NSMakeRect(16,bounds.size.height-29,MAX(0,right-26),20);
    self.status=[NSTextField labelWithString:@"Loading application…"];
    self.status.font=[NSFont systemFontOfSize:12];self.status.textColor=NSColor.secondaryLabelColor;
    self.status.frame=NSMakeRect(16,bounds.size.height-56,bounds.size.width-32,18);
    self.status.autoresizingMask=NSViewWidthSizable|NSViewMinYMargin;
    [content addSubview:self.status];
    WKWebViewConfiguration *config=[WKWebViewConfiguration new];
    config.websiteDataStore=WKWebsiteDataStore.defaultDataStore;
    if(@available(macOS 14.0,*))config.preferences.inactiveSchedulingPolicy=WKInactiveSchedulingPolicyNone;
    self.web=[[WKWebView alloc] initWithFrame:NSMakeRect(0,0,bounds.size.width,bounds.size.height-63)
                               configuration:config];
    self.web.autoresizingMask=NSViewWidthSizable|NSViewHeightSizable;
    self.web.navigationDelegate=self;self.web.UIDelegate=self;
    self.web.allowsBackForwardNavigationGestures=YES;
    [content addSubview:self.web];
    [self.window center];if(!background)[self present];
    [self.web loadRequest:[NSURLRequest requestWithURL:job]];
}
- (void)editLogin:(id)sender {
    if(!self.window.attachedSheet) [[PortalLogins new] showFor:self.window];
}
- (void)windowWillClose:(NSNotification *)notification {
    self.generation++; [self.web stopLoading];
    if(self.closed) self.closed(self);
}
- (BOOL)allowed:(NSURL *)url {
    if(![url.host.lowercaseString isEqual:self.job.host.lowercaseString])return NO;
    if(WorkdayOrigin(self.job))return WorkdayOrigin(url);
    return [url.scheme.lowercaseString isEqual:@"https"]&&!url.port&&!url.user&&!url.password;
}
- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action
 decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    // Keep new-tab application links in the same isolated window. Do not
    // replay POST bodies, downloads or scripted schemes as fresh navigations.
    BOOL safe=PublicApplicationURL(action.request.URL);
    if(!action.targetFrame){
        decisionHandler(WKNavigationActionPolicyCancel);
        if(safe&&[action.request.HTTPMethod isEqual:@"GET"]&&!action.shouldPerformDownload)
            [web loadRequest:action.request];
        return;
    }
    BOOL frame=!action.targetFrame.isMainFrame;
    if(frame&&[action.request.URL.absoluteString isEqual:@"about:blank"])safe=YES;
    if(!safe&&!frame)self.status.stringValue=@"Only public HTTPS application pages can open here.";
    decisionHandler(safe?WKNavigationActionPolicyAllow:WKNavigationActionPolicyCancel);
}
- (void)webView:(WKWebView *)web decidePolicyForNavigationResponse:(WKNavigationResponse *)response
 decisionHandler:(void (^)(WKNavigationResponsePolicy))handler {
    handler(!response.isForMainFrame||PublicApplicationURL(response.response.URL)?WKNavigationResponsePolicyAllow:WKNavigationResponsePolicyCancel);
}
- (void)setBusy:(BOOL)busy {
    _busy=busy;self.transcript.enabled=self.attach.enabled=self.fill.enabled=self.signIn.enabled=self.create.enabled=!busy;
}
- (void)webView:(WKWebView *)web didStartProvisionalNavigation:(WKNavigation *)navigation {
    self.approvedURL=nil;
    self.generation++; self.busy=YES; self.status.stringValue=@"Loading application…";
}
- (void)webView:(WKWebView *)web didFinishNavigation:(WKNavigation *)navigation {
    self.hostLabel.stringValue=web.URL.host?:@"";
    self.window.title=[@"Application • " stringByAppendingString:self.hostLabel.stringValue];
    self.busy=NO;
    self.status.stringValue=self.browseOnly?@"Viewing a listing. Open it from Queue for background preparation.":
        @"Check the role before attaching. The employer may receive a selected PDF immediately.";
}
- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if(error.code==NSURLErrorCancelled)return;
    self.busy=NO;
    self.status.stringValue=@"This application could not load. Check your connection and the job link.";
}
- (void)webView:(WKWebView *)web didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    [self webView:web didFailProvisionalNavigation:navigation withError:error];
}
- (void)webView:(WKWebView *)web runOpenPanelWithParameters:(WKOpenPanelParameters *)params initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> *))done {
    NSURL *target=web.URL;
    if(!self.window.visible||!frame.isMainFrame||!PublicApplicationURL(target)||!web.hasOnlySecureContent){done(nil);return;}
    NSUInteger generation=self.generation;
    NSOpenPanel *picker=NSOpenPanel.openPanel;
    picker.canChooseDirectories=NO; picker.allowsMultipleSelection=NO;
    [picker beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
        done(response==NSModalResponseOK&&generation==self.generation&&[web.URL isEqual:target]&&
             web.hasOnlySecureContent?picker.URLs:nil);
    }];
}
- (BOOL)canAttach:(NSURL *)target {
    return [self allowed:target]&&(SameWorkdayJob(self.job,target)||
        (!WorkdayOrigin(self.job)&&PortalApplication(self.job)&&[self.job.path isEqual:target.path]));
}
- (void)attachDocument:(NSButton *)sender {
    BOOL transcript=sender==self.transcript;
    if(self.browseOnly||self.busy||self.window.attachedSheet||(!transcript&&sender!=self.attach))return;
    NSString *label=transcript?@"transcript":@"résumé";
    NSURL *target=self.web.URL;
    if(![self canAttach:target]||!self.web.hasOnlySecureContent||![self.profileSource.URL isEqual:self.boardURL]){
        self.status.stringValue=@"Open this queued role’s original application page before attaching.";return;
    }
    NSString *script=[NSString stringWithContentsOfURL:[NSBundle.mainBundle URLForResource:@"AttachResume" withExtension:@"js"] encoding:NSUTF8StringEncoding error:nil];
    if(!script.length){self.status.stringValue=@"Attachment support is missing.";return;}
    NSUInteger generation=self.generation;
    WKContentWorld *isolated=WKContentWorld.defaultClientWorld;
    NSMutableDictionary *args=[@{@"expectedOrigin":[@"https://" stringByAppendingString:target.host.lowercaseString],
        @"expectedPath":[NSURLComponents componentsWithURL:target resolvingAgainstBaseURL:NO].percentEncodedPath,
        @"expectedHref":target.absoluteString,@"kind":transcript?@"transcript":@"resume",@"encoded":NSNull.null} mutableCopy];
    self.busy=YES;
    self.status.stringValue=[NSString stringWithFormat:@"Checking the %@ field…",label];
    [self.web callAsyncJavaScript:script arguments:args inFrame:nil inContentWorld:isolated completionHandler:^(id result,NSError *error){
        if(generation!=self.generation)return;
        if(error||![result isEqual:@"ready"]||![self.web.URL isEqual:target]||![self.profileSource.URL isEqual:self.boardURL]){
            self.busy=NO;
            self.status.stringValue=[NSString stringWithFormat:@"No unique empty %@ field. Check the form or use its upload control.",label];return;
        }
        NSString *load=transcript?@"return await queuedTranscript(jobURL,task)":@"return await queuedResume(jobURL,task)";
        NSDictionary *request=@{@"jobURL":self.job.absoluteString,@"task":self.taskID?:NSNull.null};
        [self.profileSource callAsyncJavaScript:load arguments:request
            inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:^(id pdf,NSError *problem){
            if(generation!=self.generation)return;
            if(problem||![pdf isKindOfClass:NSString.class]||![pdf length]||![self.web.URL isEqual:target]||
               !self.web.hasOnlySecureContent||![self.profileSource.URL isEqual:self.boardURL]){
                self.busy=NO;
                self.status.stringValue=transcript?@"Check the queued role, Documents and Settings → Board → Transcript PDF.":
                    @"Check Queue, the saved portal link and the PDF in Documents.";return;
            }
            args[@"encoded"]=pdf;
            [self.web callAsyncJavaScript:script arguments:args inFrame:nil inContentWorld:isolated completionHandler:^(id value,NSError *err){
                if(generation!=self.generation)return;
                self.busy=NO;
                self.status.stringValue=(!err&&[value isEqual:@"attached"])?
                    [NSString stringWithFormat:@"%@ selected. Verify the upload on the form. Nothing submitted.",label.capitalizedString]:
                    @"Could not select the PDF. Check the form before using the upload control.";
            }];
        }];
    }];
}
- (void)fillProfile:(NSButton *)button {
    if(self.browseOnly||!WorkdayApplication(self.job))return;
    if(button!=self.fill||self.busy||self.window.attachedSheet)return;
    NSURL *target=self.web.URL;
    if(!SameWorkdayJob(self.job,target)||!self.web.hasOnlySecureContent||
       ![self.profileSource.URL isEqual:self.boardURL]){
        self.status.stringValue=@"Open your local board and a secure Workday application first.";return;
    }
    NSAlert *prompt=[NSAlert new];
    prompt.messageText=[@"Fill empty fields on " stringByAppendingString:target.host];
    prompt.informativeText=@"Workday may receive these details immediately. This fills matching contact, job and education fields. With voluntary autofill enabled, it also fills your name and today’s date on disability self-identification forms. Check the order of any rows you added. Eligibility and voluntary answers stay in your profile.";
    [prompt addButtonWithTitle:@"Cancel"];
    [prompt addButtonWithTitle:@"Fill fields"];
    NSUInteger generation=self.generation;
    [prompt beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse answer){
        if(answer!=NSAlertSecondButtonReturn||generation!=self.generation||self.busy||
           ![self.profileSource.URL isEqual:self.boardURL]||![target isEqual:self.web.URL])return;
        NSString *script=[NSString stringWithContentsOfURL:[NSBundle.mainBundle URLForResource:@"WorkdayProfile" withExtension:@"js"] encoding:NSUTF8StringEncoding error:nil];
        if(!script.length){self.status.stringValue=@"Profile support is unavailable.";return;}
        self.busy=YES;
        [self.profileSource callAsyncJavaScript:@"return await profileForWorkday(jobURL)" arguments:@{@"jobURL":self.job.absoluteString} inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:^(id profile,NSError *error){
            if(generation!=self.generation)return;
            if(error||![profile isKindOfClass:NSDictionary.class]||!self.web.hasOnlySecureContent||
               ![target isEqual:self.web.URL]||![self.profileSource.URL isEqual:self.boardURL]){
                self.busy=NO;self.status.stringValue=@"Could not load your profile. Reopen the board and check the application.";return;
            }
            NSDictionary *args=@{@"expectedOrigin":[@"https://" stringByAppendingString:target.host.lowercaseString],
                @"expectedPath":[NSURLComponents componentsWithURL:target resolvingAgainstBaseURL:NO].percentEncodedPath,@"profile":profile};
            [self.web callAsyncJavaScript:script arguments:args inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld completionHandler:^(id result,NSError *err){
                if(generation!=self.generation)return;
                self.busy=NO;
                NSInteger n=(!err&&[result isKindOfClass:NSNumber.class])?[result integerValue]:0;
                self.status.stringValue=n?[NSString stringWithFormat:@"Filled %ld field%@. Review this page and finish remaining questions. Nothing submitted.",(long)n,n==1?@"":@"s"]:
                    @"No matching blank fields. Check My Information or add rows in My Experience, then review manually.";
            }];
        }];
    }];
}
- (void)useLogin:(NSButton *)button {
    if(self.browseOnly||!WorkdayApplication(self.job))return;
    NSURL *target=self.web.URL;
    if(self.busy || self.window.attachedSheet || (button!=self.create && button!=self.signIn))return;
    if(![self allowed:target] || !self.web.hasOnlySecureContent || !SameWorkdayJob(self.job,target)) {
        self.status.stringValue=@"Open the employer’s secure Workday application first.";return;
    }
    NSString *script=[NSString stringWithContentsOfURL:[NSBundle.mainBundle URLForResource:@"WorkdayLogin" withExtension:@"js"] encoding:NSUTF8StringEncoding error:nil];
    if(!script.length){self.status.stringValue=@"Workday support is missing. Rebuild the Mac app.";return;}
    self.busy=YES;
    NSUInteger generation=self.generation;
    self.status.stringValue=@"Checking the account form…";
    NSMutableDictionary *args=[@{@"operation":button==self.create?@"create":@"signin",
        @"expectedOrigin":[@"https://" stringByAppendingString:target.host.lowercaseString],
        @"expectedPath":[NSURLComponents componentsWithURL:target resolvingAgainstBaseURL:NO].percentEncodedPath,
        @"login":NSNull.null} mutableCopy];
    WKContentWorld *world=WKContentWorld.defaultClientWorld;
    [self.web callAsyncJavaScript:script arguments:args inFrame:nil inContentWorld:world completionHandler:^(id result,NSError *error){
        if(generation!=self.generation)return;
        if(error || ![result isEqual:@"ready"] || ![self.web.URL isEqual:target] || !self.web.hasOnlySecureContent){
            self.busy=NO;
            NSString *message=@"Could not verify the account form. No login was sent. Check the employer and the open form.";
            if([result isEqual:@"verification"]) message=@"Complete verification or consent on Workday before continuing. No login was sent.";
            if([result isEqual:@"occupied"]) message=@"The account form already contains information. Check it before continuing. No login was sent.";
            if([result isEqual:@"control"]) message=@"The account button is missing or unfamiliar. Continue manually on Workday. No login was sent.";
            self.status.stringValue=message;return;
        }
        NSDictionary *login=[[PortalStore new] read];
        if(!login){
            self.busy=NO;self.status.stringValue=@"Save your email and password, then choose the account action again.";
            [self editLogin:nil];return;
        }
        args[@"login"]=login;
        [self.web callAsyncJavaScript:script arguments:args inFrame:nil inContentWorld:world completionHandler:^(id outcome,NSError *err){
            if(generation!=self.generation)return;
            self.busy=NO;
            if(!err && [outcome isEqual:@"filled"]){
                self.status.stringValue=button==self.create?
                    @"Login filled. Choose Create Account on the Workday form to register.":
                    @"Login filled. Choose Sign In on the Workday form to continue.";
                return;
            }
            self.status.stringValue=(!err && [outcome isEqual:@"sent"])?
                @"Account request sent. Check Workday for confirmation or verification. No application was submitted.":
                @"Check the form for required changes. No automatic retry.";
        }];
    }];
}
@end
