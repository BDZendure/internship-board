#include "ApplicationRoute.inc"

// One live WebKit view per task. A hidden document stays in memory until the
// user ends it. No portal gets access to the dashboard's message handlers.
@interface BrowserSession : WorkdayWindow
@property(nonatomic,copy) NSString *binding,*company,*role,*phase;
@property(nonatomic) BOOL verified,applyClicked,manualClicked,settled,checking,ended;
@property(nonatomic) BOOL previewPending,observingAddress;
@property(nonatomic) NSUInteger epoch,addressVersion;
@property(nonatomic,copy) NSURL *roleCheckURL;
@property(nonatomic,strong) NSDate *deadline;
@property(nonatomic,strong) id activity;
@property(nonatomic,strong) NSButton *resumeButton,*approvalButton;
@property(nonatomic,copy) NSString *agentID,*agentBinding;
@property(nonatomic) BOOL signInAttempted,creationAttempted,authNavigating;
@property(nonatomic,copy) NSString *registrationEmail;
@property(nonatomic,copy) void (^agentReply)(NSDictionary *);
- (void)agentCommand:(NSDictionary *)command privacyEnabled:(BOOL)privacyEnabled termsEnabled:(BOOL)termsEnabled completion:(void (^)(NSDictionary *))done;
- (void)startHidden:(BOOL)hidden;
- (void)preview:(void (^)(NSDictionary *))reply;
- (void)tick;
@end

@implementation BrowserSession
#include "BrowserAgent.inc"

- (void)pause:(NSString *)phase {
    self.epoch++;
    self.checking=NO;
    self.phase=phase;
    if(![phase isEqual:@"agent"]){
        self.agentID=nil;self.agentBinding=nil;self.registrationEmail=nil;self.authNavigating=NO;
    }
    if(self.activity){
        [NSProcessInfo.processInfo endActivity:self.activity];
        self.activity=nil;
    }
    if([phase isEqual:@"running"]||[phase isEqual:@"agent"]){
        self.activity=[NSProcessInfo.processInfo beginActivityWithOptions:NSActivityUserInitiatedAllowingIdleSystemSleep
            reason:@"Preparing a queued application"];
    }
    self.resumeButton.enabled=!self.busy&&![@[@"running",@"agent",@"stale"] containsObject:phase];
    if([phase isEqual:@"stale"]){
        self.generation++;
        self.profileSource=nil;
        self.busy=YES;
        self.status.stringValue=@"This queue entry changed. Autofill is disabled.";
    }
    [self finishAgent:@{@"status":@"cancelled",@"phase":phase} pause:nil];
}
- (void)setBusy:(BOOL)busy {
    [super setBusy:busy||[self.phase isEqual:@"stale"]];
    self.resumeButton.enabled=!self.busy&&![@[@"running",@"agent"] containsObject:self.phase];
}
- (void)windowDidBecomeKey:(NSNotification *)notification {
    if([self.phase isEqual:@"running"]||[self.phase isEqual:@"agent"])[self pause:@"manual"];
}
- (void)present {
    if(![self.phase isEqual:@"stale"])[self pause:@"manual"];
    [super present];
    if(!self.browseOnly)[self refreshDestination];
}
// Only a visible native toolbar can certify an unfamiliar destination. This
// is separate from consent questions and never enables credential actions.
- (BOOL)canApprove:(NSURL *)page {
    if(!PublicApplicationURL(page)||IntermediaryHost(page.host.lowercaseString)||
       !self.web.hasOnlySecureContent||self.busy||self.ended||[self.phase isEqual:@"stale"]||
       ![self.profileSource.URL isEqual:self.boardURL])return NO;
    if([self allowed:page]){
        if(PortalApplication(self.job))return !WorkdayOrigin(self.job)&&
            [self.roleCheckURL isEqual:page]&&[self matchesJob:page];
        if(Requisitions(self.job).count&&Requisitions(page).count&&![Requisitions(self.job) isEqual:Requisitions(page)])return NO;
    }
    return YES;
}
- (BOOL)canAttach:(NSURL *)target {
    // Native toolbar attachments need an explicit destination choice when
    // the normal provider-specific path and requisition checks do not apply.
    return [self matchesJob:target]&&((PortalApplication(self.job)&&![self.roleCheckURL isEqual:target])||
        [self.approvedURL isEqual:target]);
}
- (void)refreshDestination {
    NSURL *page=self.web.URL;
    if(self.browseOnly||!page||self.ended||[self.phase isEqual:@"stale"])return;
    self.hostLabel.stringValue=page.host?:@"";
    self.window.title=[NSString stringWithFormat:@"%@ • %@ • %@",self.company,self.role,self.hostLabel.stringValue];
    BOOL approved=[self.approvedURL isEqual:page];
    BOOL canApprove=[self canApprove:page]&&!approved;
    self.approvalButton.hidden=!canApprove;
    self.approvalButton.enabled=canApprove;
    self.attach.enabled=self.transcript.enabled=!self.busy&&[self canAttach:page];
    self.create.enabled=self.signIn.enabled=self.fill.enabled=!self.busy&&SameWorkdayJob(self.job,page);
    if(self.busy)return;
    if(approved)self.status.stringValue=@"Autofill allowed for this page. Close to park it or resume preparation.";
    else if(canApprove)self.status.stringValue=[self matchesJob:page]?
        @"Check the employer and role. Allow autofill here for manual attachments.":
        @"Check this destination before allowing autofill. Sign in manually if needed.";
    else if(![self matchesJob:page])self.status.stringValue=@"Browsing only. Return to the queued application to resume autofill.";
    else self.status.stringValue=@"You have control. Close to park this form, or resume background preparation.";
}
- (void)approvePage:(NSButton *)button {
    NSURL *page=self.web.URL;
    if(button!=self.approvalButton||!self.window.visible||self.window.attachedSheet||![self canApprove:page])return;
    NSUInteger generation=self.generation,addressVersion=self.addressVersion;
    NSAlert *prompt=[NSAlert new];
    prompt.messageText=[@"Allow autofill on " stringByAppendingString:page.host];
    prompt.informativeText=[NSString stringWithFormat:
        @"Confirm that this is the application for %@ at %@. This page may receive your saved answers and selected documents. Permission ends when you leave the page. Sign-in and submission stay manual.",
        self.role,self.company];
    [prompt addButtonWithTitle:@"Cancel"];
    [prompt addButtonWithTitle:@"Allow autofill"];
    [prompt beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse answer){
        if(answer!=NSAlertSecondButtonReturn||![page isEqual:self.web.URL]||self.generation!=generation||self.addressVersion!=addressVersion||
           !self.window.visible||![self canApprove:page])return;
        self.approvedURL=page;
        [self refreshDestination];
    }];
}
- (void)webView:(WKWebView *)web didFinishNavigation:(WKNavigation *)nav {
    [super webView:web didFinishNavigation:nav];
    [self refreshDestination];
}
- (void)resumeBackground:(id)sender {
    if(self.ended||[self.phase isEqual:@"stale"]||self.window.attachedSheet||self.busy)return;
    [self pause:@"running"];
    self.deadline=[NSDate dateWithTimeIntervalSinceNow:40];
    self.settled=NO;
    [self.window orderOut:nil];
}
- (void)startHidden:(BOOL)hidden {
    if(!self.web)[self show:self.job background:YES];
    else {
        // A card opened outside Queue may have a live session or edits.
        // Reuse that exact page on a manual open without reloading it.
        self.browseOnly=NO;
        for(NSButton *control in self.savedControls)control.hidden=NO;
    }
    self.observingAddress=YES;
    [self.web addObserver:self forKeyPath:@"URL" options:NSKeyValueObservingOptionOld context:NULL];
    self.window.title=[NSString stringWithFormat:@"%@ • %@ • %@",self.company,self.role,self.job.host];
    self.resumeButton=[NSButton buttonWithTitle:@"Resume in background" target:self action:@selector(resumeBackground:)];
    NSButton *btn=self.resumeButton;
    btn.frame=NSMakeRect(self.window.contentView.bounds.size.width-194, self.window.contentView.bounds.size.height-68,182,27);
    btn.autoresizingMask=NSViewMinXMargin|NSViewMinYMargin;
    [self.window.contentView addSubview:btn];
    self.approvalButton=[NSButton buttonWithTitle:@"Allow autofill…" target:self action:@selector(approvePage:)];
    self.approvalButton.frame=NSOffsetRect(btn.frame,-138,0);
    [self.approvalButton setFrameSize:NSMakeSize(134,27)];
    self.approvalButton.autoresizingMask=btn.autoresizingMask;
    self.approvalButton.hidden=YES;
    [self.window.contentView addSubview:self.approvalButton];
    NSRect frame=self.status.frame;frame.size.width-=326;self.status.frame=frame;
    self.status.lineBreakMode=NSLineBreakByTruncatingTail;
    NSRect web=self.web.frame;web.size.height-=10;self.web.frame=web;
    if(hidden){
        [self pause:@"running"];
        self.deadline=[NSDate dateWithTimeIntervalSinceNow:40];
    }else [self present];
}
- (BOOL)windowShouldClose:(NSWindow *)sender {
    if(self.ended||self.browseOnly)return YES;
    if(![self.phase isEqual:@"stale"])[self pause:@"parked"];
    [sender orderOut:nil];
    return NO;
}
- (void)dealloc {
    if(self.observingAddress)[self.web removeObserver:self forKeyPath:@"URL"];
}
// Single-page sites may change a job ID or a hash route without loading
// a new document. Leaving a page always ends that page's approval.
- (void)observeValueForKeyPath:(NSString *)key ofObject:(id)object change:(NSDictionary *)change context:(void *)context {
    if(object!=self.web||![key isEqual:@"URL"]){
        [super observeValueForKeyPath:key ofObject:object change:change context:context];return;
    }
    if([change[NSKeyValueChangeOldKey] isEqual:self.web.URL])return;
    self.addressVersion++;self.approvedURL=nil;self.roleCheckURL=nil;
    if(!WorkdayOrigin(self.job))self.verified=NO;
    self.settled=NO;
    if(!self.web.loading&&!self.busy)[self refreshDestination];
}
- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)nav withError:(NSError *)error {
    [super webView:web didFailProvisionalNavigation:nav withError:error];
    if(error.code!=NSURLErrorCancelled){
        self.busy=NO;
        if([self.phase isEqual:@"running"]||[self.phase isEqual:@"agent"])[self pause:@"error"];
    }
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web {
    self.busy=NO;
    if(![self.phase isEqual:@"stale"])[self pause:@"error"];
    self.status.stringValue=@"WebKit stopped. End this session and check the portal for a saved draft.";
}
- (void)webView:(WKWebView *)web didStartProvisionalNavigation:(WKNavigation *)nav {
    [super webView:web didStartProvisionalNavigation:nav];
    self.approvalButton.hidden=YES;self.roleCheckURL=nil;
    if(!WorkdayOrigin(self.job))self.verified=NO;
    if(self.agentReply&&self.authNavigating){
        self.authNavigating=NO;
        [self finishAgent:@{@"status":@"pending",@"reason":@"inspect_after_navigation"} pause:nil];
    }else if(self.agentReply)[self pause:@"input"];
    if(![self.phase isEqual:@"agent"])self.epoch++;
    self.checking=NO;self.settled=NO;
}
- (BOOL)matchesJob:(NSURL *)target {
    if(!PublicApplicationURL(target)||IntermediaryHost(target.host.lowercaseString))return NO;
    if([self.approvedURL isEqual:target])return YES;
    if(!PortalApplication(self.job))return SameGeneralJob(self.job,target,self.company);
    if(![self allowed:target])return NO;
    if(WorkdayOrigin(self.job))return SameWorkdayJob(self.job,target);
    NSString *base=self.job.path;
    for(NSString *component in @[@"applyManually",@"autofillWithResume",@"apply",@"application"]){
        if([base.lastPathComponent isEqual:component])base=base.stringByDeletingLastPathComponent;
    }
    return [target.path isEqual:base]||[target.path isEqual:[base stringByAppendingString:@"/apply"]]||
           [target.path isEqual:[base stringByAppendingString:@"/application"]];
}
// Read the portal viewport without showing its window or taking control from
// the form agent. The image goes straight back to the local dashboard.
- (BOOL)canPreview:(NSURL *)target {
    return !self.ended&&![self.phase isEqual:@"stale"]&&!self.web.loading&&
           [self.profileSource.URL isEqual:self.boardURL]&&self.web.hasOnlySecureContent&&
           [target isEqual:self.web.URL]&&([self matchesJob:target]||
            (!PortalApplication(self.job)&&[target isEqual:self.job]&&PublicApplicationURL(target)));
}
- (void)preview:(void (^)(NSDictionary *))reply {
    NSURL *target=self.web.URL;
    NSRect bounds=self.web.bounds;
    if(self.previewPending||NSIsEmptyRect(bounds)||![self canPreview:target]){
        reply(@{});return;
    }
    NSUInteger generation=self.generation,epoch=self.epoch;
    WKSnapshotConfiguration *config=[WKSnapshotConfiguration new];
    config.rect=bounds;
    config.afterScreenUpdates=NO;
    CGFloat scale=MAX(1,self.window.backingScaleFactor);
    config.snapshotWidth=@(MIN(bounds.size.width,720.0/scale));
    self.previewPending=YES;
    [self.web takeSnapshotWithConfiguration:config completionHandler:^(NSImage *image,NSError *error){
        self.previewPending=NO;
        if(error||generation!=self.generation||epoch!=self.epoch||![self canPreview:target]){
            reply(@{});return;
        }
        CGImageRef pixels=[image CGImageForProposedRect:NULL context:nil hints:nil];
        if(!pixels){reply(@{});return;}
        NSBitmapImageRep *bitmap=[[NSBitmapImageRep alloc] initWithCGImage:pixels];
        NSData *jpeg=[bitmap representationUsingType:NSBitmapImageFileTypeJPEG properties:@{NSImageCompressionFactor:@0.78}];
        if(!jpeg.length||jpeg.length>512*1024){reply(@{});return;}
        reply(@{@"jpeg":[jpeg base64EncodedStringWithOptions:0],@"captured":@(NSDate.date.timeIntervalSince1970*1000)});
    }];
}
- (void)step:(NSURL *)target profile:(id)profile epoch:(NSUInteger)epoch {
    if(self.epoch!=epoch||self.ended)return;
    if(![target isEqual:self.web.URL]||!self.web.hasOnlySecureContent||![self matchesJob:target]){
        [self pause:@"outside"];return;
    }
    NSString *code=[self portalScript:@"PortalStep"],*fill=[self portalScript:@"WorkdayProfile"];
    if(!code||!fill){[self pause:@"error"];return;}
    NSString *script=[NSString stringWithFormat:@"function fillWorkday(){\n%@\n}\n%@",fill,code];
    NSDictionary *args=@{@"expectedOrigin":[@"https://" stringByAppendingString:target.host.lowercaseString],
        @"expectedPath":[NSURLComponents componentsWithURL:target resolvingAgainstBaseURL:NO].percentEncodedPath,
        @"expectedHref":target.absoluteString,@"approvedPage":@([target isEqual:self.approvedURL]),
        @"generalPortal":@(!PortalApplication(self.job)||![self allowed:target]),
        @"workday":@(SameWorkdayJob(self.job,target)),@"company":self.company,@"role":self.role,@"verified":@(self.verified),
        @"applyClicked":@(self.applyClicked),@"manualClicked":@(self.manualClicked),@"settled":@(self.settled),
        @"profile":profile?:NSNull.null};
    [self.web callAsyncJavaScript:script arguments:args inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld completionHandler:^(id result,NSError *err){
        if(self.epoch!=epoch||self.ended)return;
        self.checking=NO;
        if(err||![result isKindOfClass:NSString.class]){[self pause:@"error"];return;}
        if([result isEqual:@"wait"])return;
        if([result isEqual:@"verified"]){self.verified=YES;return;}
        if([result isEqual:@"apply"]){self.applyClicked=YES;return;}
        if([result isEqual:@"manual"]){self.manualClicked=YES;return;}
        if([result isEqual:@"filled"]){self.settled=YES;return;}
        if([result isEqual:@"profile"]&&!profile&&[self.profileSource.URL isEqual:self.boardURL]){
            self.checking=YES;
            [self.profileSource callAsyncJavaScript:@"return await browserProfile(task,url)" arguments:@{@"task":self.taskID,@"url":self.job.absoluteString}
                inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:^(id data,NSError *failure){
                if(self.epoch!=epoch||self.ended)return;
                if(failure||![data isKindOfClass:NSDictionary.class]){[self pause:@"input"];return;}
                [self step:target profile:data epoch:epoch];
            }];
            return;
        }
        [self pause:[@[@"outside",@"verification",@"history",@"error",@"signin",@"review"] containsObject:result]?result:@"input"];
    }];
}
- (void)tick {
    if(self.ended||![self.phase isEqual:@"running"])return;
    if(self.deadline.timeIntervalSinceNow<=0){[self pause:@"input"];return;}
    if(self.busy||self.checking||!self.web.URL)return;
    self.checking=YES;
    [self step:self.web.URL profile:nil epoch:self.epoch];
}
@end
