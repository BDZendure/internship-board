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

static BOOL PortalApplication(NSURL *url){
    if(WorkdayApplication(url))return YES;
    if(![url.scheme.lowercaseString isEqual:@"https"]||url.port||url.user||url.password||url.query||url.fragment)return NO;
    NSString *host=url.host.lowercaseString;
    NSDictionary *paths=@{@"jobs.lever.co":@"^/[-a-zA-Z0-9_.]+/[-a-zA-Z0-9]+(/apply)?/?$",
                          @"jobs.ashbyhq.com":@"^/[-a-zA-Z0-9_.]+/[-a-zA-Z0-9]+(/application)?/?$",
                          @"boards.greenhouse.io":@"^/[-a-zA-Z0-9_.]+/jobs/[0-9]+/?$",
                          @"job-boards.greenhouse.io":@"^/[-a-zA-Z0-9_.]+/jobs/[0-9]+/?$"};
    NSString *pattern=host.length?paths[host]:nil;
    return pattern&&url.path.length&&[url.path rangeOfString:pattern options:NSRegularExpressionSearch].location!=NSNotFound;
}

// The remote window has no board message handlers or file access. Only native
// account buttons can request an individual action on the visible form.
@interface WorkdayWindow : NSObject <NSWindowDelegate, WKNavigationDelegate, WKUIDelegate>
@property(nonatomic,strong) NSWindow *window;
@property(nonatomic,strong) WKWebView *web;
@property(nonatomic,strong) NSURL *job;
@property(nonatomic,strong) NSTextField *status;
@property(nonatomic,strong) NSButton *signIn, *create, *fill, *attach;
@property(nonatomic,weak) WKWebView *profileSource;
@property(nonatomic,copy) NSURL *boardURL;
@property(nonatomic,copy) void (^closed)(WorkdayWindow *);
@property(nonatomic) BOOL busy;
@property(nonatomic) NSUInteger generation;
@end

@implementation WorkdayWindow
- (void)show:(NSURL *)job {
    if(!PortalApplication(job)) return;
    self.job=job;
    NSRect screen=NSScreen.mainScreen.visibleFrame;
    NSRect bounds=NSMakeRect(0,0,MIN(1120,screen.size.width-48),MIN(850,screen.size.height-95));
    self.window=[[NSWindow alloc] initWithContentRect:bounds styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskClosable|NSWindowStyleMaskResizable|NSWindowStyleMaskMiniaturizable backing:NSBackingStoreBuffered defer:NO];
    self.window.title=[(WorkdayOrigin(job)?@"Workday • ":@"Application • ") stringByAppendingString:job.host];
    self.window.delegate=self; self.window.releasedWhenClosed=NO;
    self.window.contentMinSize=NSMakeSize(730,440);
    NSView *content=self.window.contentView;
    NSTextField *host=[NSTextField labelWithString:job.host];
    host.font=[NSFont boldSystemFontOfSize:14];
    host.lineBreakMode=NSLineBreakByTruncatingMiddle;
    host.frame=NSMakeRect(16,bounds.size.height-29,bounds.size.width-665,20);
    host.autoresizingMask=NSViewWidthSizable|NSViewMinYMargin;
    [content addSubview:host];
    self.signIn=[NSButton buttonWithTitle:@"Sign in" target:self action:@selector(useLogin:)];
    self.create=[NSButton buttonWithTitle:@"Create account" target:self action:@selector(useLogin:)];
    NSButton *edit=[NSButton buttonWithTitle:@"Edit login…" target:self action:@selector(editLogin:)];
    self.fill=[NSButton buttonWithTitle:@"Fill profile…" target:self action:@selector(fillProfile:)];
    self.attach=[NSButton buttonWithTitle:@"Attach résumé" target:self action:@selector(attachResume:)];
    self.attach.toolTip=@"Select your saved PDF in this queued application’s résumé field. The site may upload it immediately.";
    CGFloat right=bounds.size.width-12;
    for(NSButton *btn in (WorkdayOrigin(job)?@[self.create,self.signIn,edit,self.fill,self.attach]:@[self.attach])){
        [btn sizeToFit]; CGFloat width=btn.frame.size.width+12;right-=width;
        btn.frame=NSMakeRect(right,bounds.size.height-37,width,32);right-=4;
        btn.autoresizingMask=NSViewMinXMargin|NSViewMinYMargin;
        [content addSubview:btn];
    }
    self.status=[NSTextField labelWithString:@"Loading application…"];
    self.status.font=[NSFont systemFontOfSize:12];self.status.textColor=NSColor.secondaryLabelColor;
    self.status.frame=NSMakeRect(16,bounds.size.height-56,bounds.size.width-32,18);
    self.status.autoresizingMask=NSViewWidthSizable|NSViewMinYMargin;
    [content addSubview:self.status];
    self.web=[[WKWebView alloc] initWithFrame:NSMakeRect(0,0,bounds.size.width,bounds.size.height-63)
                               configuration:[WKWebViewConfiguration new]];
    self.web.autoresizingMask=NSViewWidthSizable|NSViewHeightSizable;
    self.web.navigationDelegate=self;self.web.UIDelegate=self;
    [content addSubview:self.web];
    [self.window center];[self.window makeKeyAndOrderFront:nil];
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
    // Permit HTTPS subframes for the portal's own widgets. Never target them.
    BOOL frame=action.targetFrame && !action.targetFrame.isMainFrame;
    BOOL allow=frame?[action.request.URL.scheme isEqual:@"https"]:action.targetFrame && [self allowed:action.request.URL];
    if(!allow && !frame) self.status.stringValue=@"That link leaves this employer’s portal. Open it separately if needed.";
    decisionHandler(allow?WKNavigationActionPolicyAllow:WKNavigationActionPolicyCancel);
}
- (void)webView:(WKWebView *)web decidePolicyForNavigationResponse:(WKNavigationResponse *)response
 decisionHandler:(void (^)(WKNavigationResponsePolicy))handler {
    handler(!response.isForMainFrame||[self allowed:response.response.URL]?WKNavigationResponsePolicyAllow:WKNavigationResponsePolicyCancel);
}
- (void)setBusy:(BOOL)busy {
    _busy=busy;self.attach.enabled=self.fill.enabled=self.signIn.enabled=self.create.enabled=!busy;
}
- (void)webView:(WKWebView *)web didStartProvisionalNavigation:(WKNavigation *)navigation {
    self.generation++; self.busy=YES; self.status.stringValue=@"Loading application…";
}
- (void)webView:(WKWebView *)web didFinishNavigation:(WKNavigation *)navigation {
    self.busy=NO; self.status.stringValue=@"Check the role before attaching. Attach résumé may upload your saved PDF immediately.";
}
- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if(error.code==NSURLErrorCancelled)return;
    self.status.stringValue=@"This application could not load. Check your connection and the job link.";
}
- (void)webView:(WKWebView *)web didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    [self webView:web didFailProvisionalNavigation:navigation withError:error];
}
- (void)webView:(WKWebView *)web runOpenPanelWithParameters:(WKOpenPanelParameters *)params initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> *))done {
    if(!frame.isMainFrame || ![self allowed:web.URL]){done(nil);return;}
    NSOpenPanel *picker=NSOpenPanel.openPanel;
    picker.canChooseDirectories=NO; picker.allowsMultipleSelection=NO;
    [picker beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
        done(response==NSModalResponseOK?picker.URLs:nil);
    }];
}
- (void)attachResume:(NSButton *)sender {
    if(self.busy||self.window.attachedSheet||sender!=self.attach)return;
    NSURL *target=self.web.URL;
    NSString *base=self.job.path;
    if([base hasSuffix:@"/applyManually"]||[base hasSuffix:@"/autofillWithResume"])base=base.stringByDeletingLastPathComponent;
    if([base hasSuffix:@"/apply"])base=base.stringByDeletingLastPathComponent;
    if([self.job.host isEqual:@"jobs.ashbyhq.com"]&&[base hasSuffix:@"/application"])
        base=[base substringToIndex:base.length-12];
    if(![self allowed:target]||!self.web.hasOnlySecureContent||![self.profileSource.URL isEqual:self.boardURL]||
       !([target.path isEqual:base]||[target.path isEqual:[base stringByAppendingString:@"/application"]]||
         [target.path isEqual:[base stringByAppendingString:@"/apply"]]||
         [target.path hasPrefix:[base stringByAppendingString:@"/apply/"]])){
        self.status.stringValue=@"Open this queued role’s original application page before attaching.";return;
    }
    NSString *script=[NSString stringWithContentsOfURL:[NSBundle.mainBundle URLForResource:@"AttachResume" withExtension:@"js"] encoding:NSUTF8StringEncoding error:nil];
    if(!script.length){self.status.stringValue=@"Attachment support is missing.";return;}
    NSUInteger generation=self.generation;
    WKContentWorld *isolated=WKContentWorld.defaultClientWorld;
    NSMutableDictionary *args=[@{@"expectedOrigin":[@"https://" stringByAppendingString:target.host.lowercaseString],
        @"expectedPath":[NSURLComponents componentsWithURL:target resolvingAgainstBaseURL:NO].percentEncodedPath,
        @"encoded":NSNull.null} mutableCopy];
    self.busy=YES;
    self.status.stringValue=@"Checking the résumé field…";
    [self.web callAsyncJavaScript:script arguments:args inFrame:nil inContentWorld:isolated completionHandler:^(id result,NSError *error){
        if(generation!=self.generation)return;
        if(error||![result isEqual:@"ready"]||![self.web.URL isEqual:target]||![self.profileSource.URL isEqual:self.boardURL]){
            self.busy=NO;self.status.stringValue=@"No unique empty résumé field. Check existing files or use the site’s upload control.";return;
        }
        [self.profileSource callAsyncJavaScript:@"return await queuedResume(jobURL)" arguments:@{@"jobURL":self.job.absoluteString}
            inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:^(id pdf,NSError *problem){
            if(generation!=self.generation)return;
            if(problem||![pdf isKindOfClass:NSString.class]||![pdf length]||![self.web.URL isEqual:target]||
               !self.web.hasOnlySecureContent||![self.profileSource.URL isEqual:self.boardURL]){
                self.busy=NO;self.status.stringValue=@"Check Queue, the saved portal link and the PDF in Documents.";return;
            }
            args[@"encoded"]=pdf;
            [self.web callAsyncJavaScript:script arguments:args inFrame:nil inContentWorld:isolated completionHandler:^(id value,NSError *err){
                if(generation!=self.generation)return;
                self.busy=NO;
                self.status.stringValue=(!err&&[value isEqual:@"attached"])?@"Résumé selected. Verify the upload on the form. Nothing submitted.":@"Could not select the PDF. Check the form before using the upload control.";
            }];
        }];
    }];
}
- (void)fillProfile:(NSButton *)button {
    if(!WorkdayOrigin(self.job))return;
    if(button!=self.fill||self.busy||self.window.attachedSheet)return;
    NSURL *target=self.web.URL;
    if(![self allowed:target]||!self.web.hasOnlySecureContent||![target.path containsString:@"/job/"]||
       ![self.profileSource.URL isEqual:self.boardURL]){
        self.status.stringValue=@"Open your local board and a secure Workday application first.";return;
    }
    NSAlert *prompt=[NSAlert new];
    prompt.messageText=[@"Fill empty fields on " stringByAppendingString:target.host];
    prompt.informativeText=@"Workday may receive these details immediately. Contact information, jobs and education can fill matching fields on this page. Check the order of any rows you added. Eligibility and voluntary answers stay in your profile.";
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
    if(!WorkdayOrigin(self.job))return;
    NSURL *target=self.web.URL;
    if(self.busy || self.window.attachedSheet || (button!=self.create && button!=self.signIn))return;
    if(![self allowed:target] || !self.web.hasOnlySecureContent || ![target.path containsString:@"/job/"]) {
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
