#import "../macos/PortalLogins.m"
#import "../macos/Workday.m"
#import "../macos/BrowserSession.m"

// Run the real sign-in adapter in an offscreen WKWebView. No navigation,
// saved login, dashboard or external request is involved.
static id waitFor(id (^read)(void)) {
    NSDate *end=[NSDate dateWithTimeIntervalSinceNow:9];
    id result=nil;
    while(!(result=read()) && end.timeIntervalSinceNow>0)
        [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.02]];
    return result;
}
static id evaluate(WKWebView *web,NSString *script,NSDictionary *args) {
    __block id result=nil;
    [web callAsyncJavaScript:script arguments:args inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld
        completionHandler:^(id value,NSError *err){result=err?@"error":value;}];
    return waitFor(^id{return result;});
}
@interface TestNavigation : NSObject <WKNavigationDelegate>
@property(nonatomic) BOOL failed;
@end
@implementation TestNavigation
- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)n withError:(NSError *)error {
    NSLog(@"Fixture load error: %@ %ld",error.domain,(long)error.code);self.failed=YES;
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web {
    NSLog(@"Fixture web process terminated");self.failed=YES;
}
@end
#define CHECK(x) if(!(x)){fprintf(stderr,"Failed at %d: %s\n",__LINE__,#x);return 1;}
// Exercise AppKit delivery separately on hosts where the sandbox prevents
// starting an additional WebContent service.
@interface TestView : NSView
@property(nonatomic,strong) NSURL *URL;
@property(nonatomic) BOOL hasOnlySecureContent;
@property(nonatomic,getter=isLoading) BOOL loading;
@property(nonatomic) CGFloat pageZoom,magnification;
@property(nonatomic) NSUInteger down,up;
@property(nonatomic,copy) NSDictionary *point;
@end
@implementation TestView
- (BOOL)isFlipped {return YES;}
- (void)mouseDown:(NSEvent *)event {
    // A sandbox without a WindowServer assigns window number 0 and nil
    // event.window. The receiving view must still belong to this hidden window.
    NSAssert(self.window&&event.windowNumber==self.window.windowNumber&&
             (!event.window||event.window==self.window)&&event.type==NSEventTypeLeftMouseDown,@"view-local down only");
    NSAssert(NSEqualPoints([self convertPoint:event.locationInWindow fromView:nil],NSMakePoint(100,90)),@"target");
    self.down++;
}
- (void)mouseUp:(NSEvent *)event {
    NSAssert(event.type==NSEventTypeLeftMouseUp&&self.down==1,@"one pair");self.up++;
}
- (void)callAsyncJavaScript:(NSString *)source arguments:(NSDictionary *)args inFrame:(id)frame
 inContentWorld:(id)world completionHandler:(void (^)(id,NSError *))done {
    if([args[@"agentStage"] isEqual:@"activate"])done(self.point,nil);
    else done(@"inspect",nil);
}
@end
static int appKitTest(void) {
    for(NSString *issue in @[@"valid",@"size",@"bounds",@"create",@"changed",@"zoom",@"inactive"]){
        BrowserSession *session=[BrowserSession new];
        session.window=[[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,640,550)
           styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
        TestView *view=[[TestView alloc] initWithFrame:NSMakeRect(0,0,640,480)];
        [session.window.contentView addSubview:view];
        view.URL=session.job=[NSURL URLWithString:@"https://example.wd5.myworkdayjobs.com/Jobs/job/City/Developer_REQ-1/apply/applyManually"];
        view.hasOnlySecureContent=YES;view.pageZoom=[issue isEqual:@"zoom"]?2:1;view.magnification=1;
        view.point=@{@"x":[issue isEqual:@"bounds"]?@999:@100,@"y":@90,@"width":[issue isEqual:@"size"]?@680:@640,@"height":@480};
        session.web=(id)view;session.boardURL=view.URL;session.profileSource=(id)view;
        session.phase=@"agent";session.agentID=@"fixture";session.signInAttempted=![issue isEqual:@"inactive"];
        if([issue isEqual:@"changed"])session.job=[NSURL URLWithString:@"https://other.example.org"];
        __block NSDictionary *reply=nil;
        session.agentReply=^(NSDictionary *r){reply=r;};
        [session accountStage:@"activate" create:[issue isEqual:@"create"] epoch:session.epoch target:view.URL
                       script:@"fixture" login:@{@"email":@"test@example.org"} remaining:2];
        CHECK(waitFor(^id{return reply;}));
        CHECK(view.down==[issue isEqual:@"valid"]&&view.up==view.down);
        CHECK(!session.window.visible&&!session.registrationEmail);
    }
    NSLog(@"PASS AppKit hidden sign-in dispatch, dimensions, bounds, creation and target guards.");
    return 0;
}
int main(int argc,const char *argv[]) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        if(argc==2&&!strcmp(argv[1],"--events"))return appKitTest();
        BrowserSession *session=[BrowserSession new];
        NSRect frame=NSMakeRect(0,0,720,540);
        session.window=[[NSWindow alloc] initWithContentRect:frame styleMask:NSWindowStyleMaskTitled
                                                    backing:NSBackingStoreBuffered defer:NO];
        WKWebViewConfiguration *cfg=[WKWebViewConfiguration new];
        cfg.websiteDataStore=WKWebsiteDataStore.nonPersistentDataStore;
        WKWebView *web=session.web=[[WKWebView alloc] initWithFrame:NSMakeRect(0,0,720,470) configuration:cfg];
        [session.window.contentView addSubview:web];
        NSString *origin=@"https://example.wd5.myworkdayjobs.com";
        NSString *path=@"/en-US/Jobs/job/City/Developer_REQ-1/apply/applyManually";
        NSURL *job=session.job=[NSURL URLWithString:[origin stringByAppendingString:path]];
        NSString *fixture=@"<meta http-equiv='Content-Security-Policy' content=\"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'\">"
        "<h3 id=authViewTitle>Sign In</h3><form data-automation-id=signInFormo method=post>"
        "<input data-automation-id=email type=email autocomplete=email>"
        "<input data-automation-id=password type=password autocomplete=current-password>"
        "<div role=button aria-label='Sign In' tabindex=0 style='margin:32px;width:160px;height:52px'>Sign In</div></form>"
        "<button data-automation-id=createAccountLink>Create Account</button><button>Submit Application</button>"
        "<script>let attempts=0;document.body.dataset.result='none';"
        "addEventListener('click',e=>{e.preventDefault();document.body.dataset.result=(++attempts===1&&"
        "e.target.getAttribute('aria-label')==='Sign In')?(e.isTrusted?'native':'synthetic'):'wrong';"
        "if(document.body.dataset.result==='native')document.querySelector('form').remove()});</script>";
        TestNavigation *navigation=[TestNavigation new];web.navigationDelegate=navigation;
        [web loadHTMLString:fixture baseURL:job];
        id ready=waitFor(^id{return (navigation.failed||(!web.loading&&web.URL))?@YES:nil;});
        NSLog(@"Synthetic document: %@, loading=%d, secure=%d",web.URL,web.loading,web.hasOnlySecureContent);
        CHECK(ready&&[web.URL isEqual:job]);
        session.boardURL=web.URL;session.profileSource=web;session.phase=@"agent";
        session.agentID=@"fixture";session.signInAttempted=YES;
        NSString *guard=[NSString stringWithContentsOfFile:@"macos/Verification.js" encoding:NSUTF8StringEncoding error:nil];
        NSString *js=[guard stringByAppendingString:[NSString stringWithContentsOfFile:@"macos/WorkdayLogin.js" encoding:NSUTF8StringEncoding error:nil]];
        NSDictionary *login=@{@"email":@"fixture@example.org",@"password":@"fixture-only"};
        NSMutableDictionary *args=[@{@"agentStage":@"prepare",@"operation":@"signin",@"expectedOrigin":origin,
                                     @"expectedPath":path,@"login":NSNull.null} mutableCopy];
        CHECK([evaluate(web,js,args) isEqual:@"ready"]);
        args[@"agentStage"]=@"fill";args[@"login"]=login;
        CHECK([evaluate(web,js,args) isEqual:@"filled"]);
        __block NSDictionary *reply=nil;
        session.agentReply=^(NSDictionary *r){reply=r;};
        [session accountStage:@"activate" create:NO epoch:session.epoch target:job script:js login:login remaining:2];
        CHECK(waitFor(^id{return reply;}));
        id result=evaluate(web,@"return document.body.dataset.result",@{});
        NSLog(@"Hidden fixture: %@, %@",result,reply[@"reason"]);
        CHECK([result isEqual:@"native"]);
        CHECK([reply[@"reason"] isEqual:@"inspect_account_result"]);
        CHECK(!session.window.visible&&!session.registrationEmail);
        NSLog(@"PASS hidden Workday sign-in issued one native click only, without showing the window.");
    }
    return 0;
}
