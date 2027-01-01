#include "ApplicationRoute.inc"

// One live WebKit view per task. A hidden document stays in memory until the
// user ends it. No portal gets access to the dashboard's message handlers.
@interface BrowserSession : WorkdayWindow
@property(nonatomic,copy) NSString *binding,*company,*role,*phase;
@property(nonatomic) BOOL verified,applyClicked,manualClicked,settled,checking,ended;
@property(nonatomic) BOOL previewPending,observingAddress;
@property(nonatomic) NSUInteger epoch;
@property(nonatomic,copy) NSURL *applicationURL;
@property(nonatomic) BOOL checkedListing;
@property(nonatomic) NSTimeInterval redirectUntil;
@property(nonatomic,strong) NSDate *deadline;
@property(nonatomic,strong) id activity;
@property(nonatomic,strong) NSButton *resumeButton;
@property(nonatomic,copy) NSString *agentID,*agentBinding;
@property(nonatomic) BOOL signInAttempted,creationAttempted,authNavigating;
@property(nonatomic,copy) NSString *registrationEmail;
@property(nonatomic,copy) void (^agentReply)(NSDictionary *);
- (void)agentCommand:(NSDictionary *)command privacyEnabled:(BOOL)privacyEnabled termsEnabled:(BOOL)termsEnabled completion:(void (^)(NSDictionary *))done;
- (void)startHidden:(BOOL)hidden;
- (BOOL)followListing;
- (BOOL)matchesJob:(NSURL *)target;
- (NSString *)routeIssue:(NSURL *)target;
- (BOOL)generalPortal;
- (void)preview:(void (^)(NSDictionary *))reply;
- (void)captureWithMasks:(NSArray *)masks reply:(void (^)(NSDictionary *))reply;
- (void)tick;
@end

@implementation BrowserSession
#include "BrowserAgent.inc"

- (void)pause:(NSString *)phase {
    self.epoch++;
    self.checking=NO;
    self.phase=phase;
    if(![phase isEqual:@"agent"]){
        self.redirectUntil=0;self.agentID=nil;self.agentBinding=nil;self.registrationEmail=nil;self.authNavigating=NO;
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
- (BOOL)canAttach:(NSURL *)target {
    return !self.browseOnly&&[self matchesJob:target];
}
- (void)refreshDestination {
    NSURL *page=self.web.URL;
    if(self.browseOnly||!page||self.ended||[self.phase isEqual:@"stale"])return;
    self.hostLabel.stringValue=page.host?:@"";
    self.window.title=[NSString stringWithFormat:@"%@ • %@ • %@",self.company,self.role,self.hostLabel.stringValue];
    self.attach.enabled=self.transcript.enabled=!self.busy&&self.web.hasOnlySecureContent&&[self canAttach:page];
    self.create.enabled=self.signIn.enabled=self.fill.enabled=!self.busy&&SameWorkdayJob(self.job,page);
    if(self.busy)return;
    if(![self matchesJob:page])self.status.stringValue=@"Browsing only. Open the employer application to use autofill.";
    else self.status.stringValue=@"You have control. Close to park this form, or resume background preparation.";
}
// The original job stays bound to the queue and its saved documents. Keep
// the actual recruiting portal local to this window, including redirect URLs.
- (void)webView:(WKWebView *)web didFinishNavigation:(WKNavigation *)nav {
    [super webView:web didFinishNavigation:nav];
    NSURL *source=self.applicationURL?:self.job;
    NSURL *page=web.URL;
    if(!self.browseOnly&&PublicApplicationURL(page)&&!IntermediaryHost(page.host.lowercaseString)&&
       ![source.host.lowercaseString isEqual:page.host.lowercaseString]&&
       JobrightListing(source)){
        self.applicationURL=page;
    }
    [self refreshDestination];
}
// Resolve a Jobright card once, only during requested background preparation.
// Reading a link never exposes the profile, documents or session to Jobright.
- (BOOL)followListing {
    NSURL *page=self.web.URL;
    if(self.browseOnly||self.checkedListing||self.applicationURL||!JobrightListing(self.job)||
       ![self.job.path isEqual:page.path]||!JobrightListing(page)||!self.web.hasOnlySecureContent||
       ![self.profileSource.URL isEqual:self.boardURL]||self.window.visible||self.ended)return NO;
    self.checkedListing=YES;
    NSString *script=[self portalScript:@"Jobright"];
    if(!script.length)return NO;
    self.busy=YES;
    NSUInteger generation=self.generation;
    NSString *phase=self.phase,*owner=self.agentID;
    [self.web callAsyncJavaScript:script arguments:@{@"expectedHref":page.absoluteString}
        inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld completionHandler:^(id value,NSError *error){
        if(self.ended||self.generation!=generation)return;
        self.busy=NO;
        [self refreshDestination];
        if(error||![self.phase isEqual:phase]||owner!=self.agentID||self.window.visible||![page isEqual:self.web.URL]||
            !self.web.hasOnlySecureContent||![self.profileSource.URL isEqual:self.boardURL]||
            ![value isKindOfClass:NSString.class])return;
        NSURL *url=[NSURL URLWithString:value];
        if(!PublicApplicationURL(url)||IntermediaryHost(url.host.lowercaseString))return;
        self.applicationURL=url;
        self.busy=YES;
        [self.web loadRequest:[NSURLRequest requestWithURL:url]];
    }];
    return YES;
}
- (void)resumeBackground:(id)sender {
    if(self.ended||[self.phase isEqual:@"stale"]||self.window.attachedSheet||self.busy)return;
    [self pause:@"running"];
    self.deadline=[NSDate dateWithTimeIntervalSinceNow:40];
    self.settled=NO;
    [self.window orderOut:nil];
}
- (void)startHidden:(BOOL)hidden {
    if(!self.web){[self show:self.job background:YES];}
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
    NSRect frame=self.status.frame;frame.size.width-=188;self.status.frame=frame;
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
// a new document. Refresh the controls for the current URL.
- (void)observeValueForKeyPath:(NSString *)key ofObject:(id)object change:(NSDictionary *)change context:(void *)context {
    if(object!=self.web||![key isEqual:@"URL"]){
        [super observeValueForKeyPath:key ofObject:object change:change context:context];return;
    }
    if([change[NSKeyValueChangeOldKey] isEqual:self.web.URL])return;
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
    if(!WorkdayOrigin(self.job))self.verified=NO;
    if(self.agentReply&&self.authNavigating){
        self.authNavigating=NO;
        [self finishAgent:@{@"status":@"pending",@"reason":@"inspect_after_navigation"} pause:nil];
    }else if(self.agentReply)[self pause:@"input"];
    if(![self.phase isEqual:@"agent"])self.epoch++;
    self.checking=NO;self.settled=NO;
}
- (BOOL)generalPortal {
    NSURL *job=self.applicationURL?:self.job;
    return !PortalApplication(job)||(WorkdayOrigin(job)&&!SameWorkdayJob(self.job,job));
}
- (BOOL)matchesJob:(NSURL *)target {
    return [self routeIssue:target]==nil;
}
- (NSString *)routeIssue:(NSURL *)target {
    if(!PublicApplicationURL(target))return @"invalid_destination";
    if(IntermediaryHost(target.host.lowercaseString))return @"intermediary";
    NSURL *job=self.applicationURL?:self.job;
    if(!PublicApplicationURL(job))return @"invalid_source";
    if(!WorkdayOrigin(job)&&!PortalApplication(job))return GeneralRouteIssue(job,target);
    if(![job.host.lowercaseString isEqual:target.host.lowercaseString])return @"host_changed";
    if(WorkdayOrigin(job))return SameWorkdayJob(job,target)?nil:@"workday_job_changed";
    NSString *base=job.path;
    for(NSString *component in @[@"applyManually",@"autofillWithResume",@"apply",@"application"]){
        if([base.lastPathComponent isEqual:component])base=base.stringByDeletingLastPathComponent;
    }
    return ([target.path isEqual:base]||[target.path isEqual:[base stringByAppendingString:@"/apply"]]||
           [target.path isEqual:[base stringByAppendingString:@"/application"]])?nil:@"route_changed";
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
    [self captureWithMasks:nil reply:reply];
}
- (void)captureWithMasks:(NSArray *)masks reply:(void (^)(NSDictionary *))reply {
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
        if(masks.count){
            // Draw on a separate bitmap, never on the portal or its dashboard preview.
            CGFloat w=CGImageGetWidth(pixels),h=CGImageGetHeight(pixels);
            CGColorSpaceRef space=CGColorSpaceCreateDeviceRGB();
            CGContextRef ctx=CGBitmapContextCreate(NULL,w,h,8,0,space,(CGBitmapInfo)kCGImageAlphaPremultipliedLast);
            CGColorSpaceRelease(space);
            if(!ctx){reply(@{});return;}
            CGContextDrawImage(ctx,CGRectMake(0,0,w,h),pixels);
            CGContextSetRGBFillColor(ctx,0.18,0.18,0.18,1);
            for(NSArray *rect in masks){
                if(![rect isKindOfClass:NSArray.class]||rect.count!=4||
                    ![rect[0] isKindOfClass:NSNumber.class]||![rect[1] isKindOfClass:NSNumber.class]||
                    ![rect[2] isKindOfClass:NSNumber.class]||![rect[3] isKindOfClass:NSNumber.class]){
                    CGContextRelease(ctx);reply(@{});return;
                }
                CGFloat x=[rect[0] doubleValue],y=[rect[1] doubleValue],right=[rect[2] doubleValue],bottom=[rect[3] doubleValue];
                if(!(x>=0&&y>=0&&right<=1&&bottom<=1&&right>x&&bottom>y)){
                    CGContextRelease(ctx);reply(@{});return;
                }
                CGContextFillRect(ctx,CGRectIntegral(CGRectMake(x*w,(1-bottom)*h,(right-x)*w,(bottom-y)*h)));
            }
            CGImageRef redacted=CGBitmapContextCreateImage(ctx);
            CGContextRelease(ctx);
            if(!redacted){reply(@{});return;}
            bitmap=[[NSBitmapImageRep alloc] initWithCGImage:redacted];
            CGImageRelease(redacted);
        }
        NSData *jpeg=[bitmap representationUsingType:NSBitmapImageFileTypeJPEG properties:@{NSImageCompressionFactor:@0.78}];
        if(masks&&jpeg.length>160000){
            jpeg=[bitmap representationUsingType:NSBitmapImageFileTypeJPEG properties:@{NSImageCompressionFactor:@0.45}];
            if(jpeg.length>160000){reply(@{});return;}
        }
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
        @"expectedHref":target.absoluteString,
        @"generalPortal":@([self generalPortal]),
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
    if([self followListing])return;
    self.checking=YES;
    [self step:self.web.URL profile:nil epoch:self.epoch];
}
@end
