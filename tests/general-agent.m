// Exercise the real board-to-native command boundary with in-memory WebKit
// doubles. No browser window, remote connection or applicant data is needed.
#define main app_entry
#import "../macos/Internships.m"
#undef main

@interface BoundSession: BrowserSession
@property(nonatomic) NSUInteger shown;
@property(nonatomic) NSUInteger snapshots;
@property(nonatomic) BOOL invalidateCapture;
@end
@implementation BoundSession
- (void)present {self.shown++;}
- (void)captureWithMasks:(NSArray *)masks reply:(void (^)(NSDictionary *))reply {
    self.snapshots++;
    if(self.invalidateCapture)[self pause:@"manual"];
    reply(@{@"jpeg":@"/9j/2Q==",@"captured":@1000});
}
- (NSString *)portalScript:(NSString *)name {return name;}
@end
@interface OpenListing: BrowserSession
@property(nonatomic) BOOL linked;
@end
@implementation OpenListing
- (void)startHidden:(BOOL)hidden {
    NSAssert(!hidden&&self.browseOnly&&self.web,@"link the current listing on manual open only");
    self.linked=YES;
}
@end
@interface AgentView: NSObject
@property(nonatomic,copy) NSURL *URL;
@property(nonatomic,copy) NSDictionary *binding;
@property(nonatomic,copy) NSDictionary *last;
@property(nonatomic) BOOL blockCapture;
@property(nonatomic,copy) NSString *verificationReason;
@property(nonatomic) BOOL hasOnlySecureContent;
@property(nonatomic,getter=isLoading) BOOL loading;
@end
@implementation AgentView
- (void)callAsyncJavaScript:(NSString *)source arguments:(NSDictionary *)args inFrame:(id)frame
 inContentWorld:(id)world completionHandler:(void (^)(id,NSError *))done {
    if(self.binding){
        NSAssert([source containsString:@"browserAgentTarget"],@"local board binding only");
        done(self.binding,nil);
    }else{
        NSAssert([source isEqual:@"PortalAgent"],@"only the isolated form adapter");
        self.last=args;
        if(self.verificationReason){
            done(@{@"status":@"verification",@"reason":self.verificationReason},nil);
        }else if([args[@"command"][@"action"] isEqual:@"snapshot"]){
            done(@{@"status":@"ok",@"capture":@(!self.blockCapture),@"masks":@[]},nil);
        }else done(@{@"status":@"ok",@"advanced":@YES},nil);
    }
}
@end
// The listing gets no profile data. It can only supply an application URL.
@interface ListingView: AgentView
@property(nonatomic,copy) NSString *stringValue;
@property(nonatomic,copy) void (^resolve)(id,NSError *);
@property(nonatomic,copy) NSURL *loaded;
@end
@implementation ListingView
- (void)callAsyncJavaScript:(NSString *)source arguments:(NSDictionary *)args inFrame:(id)frame
 inContentWorld:(id)world completionHandler:(void (^)(id,NSError *))done {
    if([source isEqual:@"Jobright"]){
        NSAssert(args.count==1&&[args[@"expectedHref"] isEqual:self.URL.absoluteString],@"link lookup only");
        self.resolve=done;
    }else [super callAsyncJavaScript:source arguments:args inFrame:frame inContentWorld:world completionHandler:done];
}
- (void)loadRequest:(NSURLRequest *)request { self.loaded=request.URL; }
@end

static void testListing(AgentView *board) {
    NSURL *posting=[NSURL URLWithString:@"https://jobright.ai/jobs/info/0123456789"];
    NSURL *vendor=[NSURL URLWithString:@"https://jobs.vendor.example/roles/42"];
    for(NSString *mode in @[@"apply",@"takeover",@"local",@"ambiguous",@"aggregator"]){
        ListingView *view=[ListingView new];
        BoundSession *s=[BoundSession new];
        s.job=view.URL=posting;s.web=(id)view;s.hostLabel=(id)view;s.profileSource=(id)board;s.boardURL=board.URL;
        s.phase=@"agent";s.agentID=@"agent";s.company=@"Example";s.role=@"Software Intern";
        view.hasOnlySecureContent=YES;
        NSCAssert(![s canAttach:posting],@"no document access for a listing");
        __block NSDictionary *reply=nil;
        void (^done)(NSDictionary *)=^(NSDictionary *value){reply=value;};
        [s agentCommand:@{@"action":@"inspect"} privacyEnabled:NO termsEnabled:NO completion:done];
        NSCAssert([reply[@"status"] isEqual:@"loading"]&&view.resolve,@"waiting for link");
        [s agentCommand:@{@"action":@"inspect"} privacyEnabled:NO termsEnabled:NO completion:done];
        if([mode isEqual:@"takeover"])[s pause:@"manual"];
        NSString *target=[mode isEqual:@"local"]?@"https://127.0.0.1/":
            [mode isEqual:@"aggregator"]?@"https://indeed.com/jobs/111":
            [mode isEqual:@"ambiguous"]?nil:vendor.absoluteString;
        view.resolve(target,nil);
        view.resolve=nil;
        if(![mode isEqual:@"apply"]){
            NSCAssert(!view.loaded&&!s.applicationURL,@"leave unsuccessful lookups untouched");continue;
        }
        NSCAssert([view.loaded isEqual:vendor]&&[s.job isEqual:posting],@"preserve the original card");
        view.URL=vendor;
        [s webView:(id)view didFinishNavigation:nil];
        [s agentCommand:@{@"action":@"inspect"} privacyEnabled:NO termsEnabled:NO completion:done];
        NSCAssert([reply[@"status"] isEqual:@"ok"]&&[view.last[@"expectedHref"] isEqual:vendor.absoluteString]&&
            [s canAttach:vendor]&&![s canAttach:posting],@"vendor form accessible in original session");
        NSCAssert(![s canAttach:[NSURL URLWithString:@"https://unrelated.example/roles/42"]],@"unrelated navigation");
    }
}

// Enter after the account button has been sent. No saved credentials or
// portal access are needed to exercise the native fallback decision.
@interface AccountView: AgentView
@property(nonatomic,copy) NSString *observed,*settled;
@property(nonatomic) NSUInteger reads;
@end
@implementation AccountView
- (void)callAsyncJavaScript:(NSString *)source arguments:(NSDictionary *)args inFrame:(id)frame
 inContentWorld:(id)world completionHandler:(void (^)(id,NSError *))done {
    NSAssert([source isEqual:@"WorkdayLogin"]&&args[@"login"]==NSNull.null,@"account observation carries no credentials");
    NSString *stage=self.reads++?@"settled":@"observe";
    NSAssert([args[@"agentStage"] isEqual:stage]&&self.reads<=2,@"never activate from an observation");
    NSString *outcome=self.reads==1?self.observed:self.settled;
    NSAssert(outcome,@"only a pending sign-in may need a settled check");
    done(outcome,nil);
}
@end

static void testAccountFallback(AgentView *board) {
    NSString *email=@"intern@example.org";
    void (^check)(NSString *,NSString *,BOOL,NSString *)=^(NSString *observed,NSString *settled,BOOL creating,NSString *eligibleStatus){
        AccountView *page=[AccountView new];
        BoundSession *session=[BoundSession new];
        session.boardURL=board.URL;session.profileSource=(id)board;
        session.web=(id)page;page.hasOnlySecureContent=YES;
        session.job=page.URL=[NSURL URLWithString:@"https://example.wd5.myworkdayjobs.com/en-US/Jobs/job/City/Developer_REQ-1/apply/applyManually"];
        session.phase=@"agent";session.agentID=@"current";
        session.signInAttempted=YES;session.creationAttempted=creating;
        page.observed=observed;page.settled=settled;
        __block NSDictionary *reply=nil;
        void (^capture)(NSDictionary *)=^(NSDictionary *r){reply=r;};
        session.agentReply=capture;
        [session accountStage:@"observe" create:creating epoch:session.epoch target:page.URL
                       script:@"WorkdayLogin" login:@{@"email":email} remaining:0];
        NSCAssert(reply&&page.reads==(settled?2:1),@"expected only the indicated observation stages");
        NSCAssert(![reply.description containsString:email],@"never return the saved email");
        if(!eligibleStatus){
            NSCAssert(!session.registrationEmail&&![reply[@"reason"] isEqual:@"creation_available"],@"no fallback");
            return;
        }
        NSCAssert([reply[@"status"] isEqual:eligibleStatus]&&[reply[@"reason"] isEqual:@"creation_available"],@"report precise eligibility");
        NSCAssert([session.agentID isEqual:@"current"]&&[session.registrationEmail isEqual:email],@"only the same session and email");
        session.creationAttempted=YES;
        reply=nil;session.agentReply=capture;
        [session agentAccount:YES epoch:session.epoch target:page.URL];
        NSCAssert([reply[@"status"] isEqual:@"input"],@"never repeat a registration attempt");
        [session pause:@"manual"];
        NSCAssert(!session.registrationEmail&&!session.agentID,@"takeover revokes registration");
    };
    check(@"missing",nil,NO,@"account_not_found");
    check(@"failed",nil,NO,@"sign_in_failed");
    check(@"pending",@"unchanged",NO,@"sign_in_unchanged");
    check(@"pending",@"unconfirmed",NO,nil);
    check(@"pending",@"waiting",NO,nil);
    check(@"click_missed",nil,NO,nil);
    check(@"obstructed",nil,NO,nil);
    check(@"pending",@"verification",NO,nil);
    check(@"rejected",nil,NO,nil);
    check(@"inspect",nil,NO,nil);
    check(@"pending",nil,YES,nil);
    check(@"failed",nil,YES,nil);
}

static NSDictionary *sendCommand(BoardApp *app,NSDictionary *command) {
    __block NSDictionary *reply=nil;
    [app handleAgent:command reply:^(NSDictionary *value){reply=value;}];
    NSCAssert(reply,@"expected synchronous reply from test double");
    return reply;
}
int main(void) {
    @autoreleasepool {
        BoardApp *app=[BoardApp new];
        BoundSession *session=[BoundSession new];
        AgentView *board=[AgentView new],*page=[AgentView new];
        NSString *task=@"0123456789abcdef0123456789abcdef";
        NSString *url=@"https://careers.example.com/detail?jobId=23";
        NSString *full=[url stringByAppendingString:@"&lang=en#form"];
        NSURL *folder=[NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:NSUUID.UUID.UUIDString]];
        NSFileManager *fm=NSFileManager.defaultManager;
        NSCAssert([fm createDirectoryAtURL:folder withIntermediateDirectories:NO attributes:nil error:nil],@"temp board");
        board.URL=app.board=[folder URLByAppendingPathComponent:@"board.html"];
        testAccountFallback(board);
        testListing(board);
        session.boardURL=app.board;
        app.web=session.profileSource=(id)board;
        session.company=@"Example";session.role=@"Developer Intern";
        session.taskID=task;session.binding=@"bound";session.agentID=@"active";session.phase=@"agent";
        app.sessions=[@{task:session} mutableCopy];
        void (^showHandoff)(NSString *,NSString *,BOOL)=^(NSString *phase,NSString *binding,BOOL expected){
            NSDictionary *request=@{@"task":task,@"action":@"showHandoff",@"phase":phase,@"binding":binding};
            NSString *body=[[NSString alloc]initWithData:[NSJSONSerialization dataWithJSONObject:request options:0 error:nil] encoding:NSUTF8StringEncoding];
            NSUInteger before=session.shown;
            [app browserMessage:body reply:^(id ok,NSString *error){NSCAssert([ok boolValue]==expected,@"handoff result");}];
            NSCAssert(session.shown==before+expected,@"only current handoffs open a window");
        };
        showHandoff(@"review",@"bound",NO);
        showHandoff(@"agent",@"bound",NO);
        session.phase=@"verification";
        showHandoff(@"verification",@"old",NO);
        showHandoff(@"review",@"bound",NO);
        showHandoff(@"verification",@"bound",YES);
        session.phase=@"review";
        showHandoff(@"review",@"bound",YES);
        session.phase=@"agent";
        session.web=(id)page;session.job=page.URL=[NSURL URLWithString:full];
        page.hasOnlySecureContent=YES;
        board.binding=@{@"task":task,@"board":@"board",@"company":session.company,@"role":session.role,
                        @"url":full,@"publicURL":url,@"binding":session.binding};
        NSMutableDictionary *msg=[@{@"action":@"advance",@"id":@"fixture",@"task":task,@"session":session.agentID,
            @"board":@"board",@"company":session.company,@"role":session.role,@"url":url} mutableCopy];
        NSCAssert([sendCommand(app,msg)[@"advanced"] boolValue],@"advance routed to the bound page");
        NSCAssert([page.last[@"expectedHref"] isEqual:full]&&[page.last[@"generalPortal"] boolValue]&&
                  !page.last[@"approvedPage"],@"live URL is native only");
        NSMutableDictionary *intermediate=[msg mutableCopy];
        intermediate[@"action"]=@"inspect";
        page.URL=[NSURL URLWithString:@"https://other.example.org/path"];
        page.last=nil;
        NSCAssert([sendCommand(app,intermediate)[@"reason"] isEqual:@"redirect_pending"]&&
                  !page.last&&session.agentID,@"never inspect an intermediate redirect");
        page.URL=[NSURL URLWithString:full];
        NSCAssert([sendCommand(app,intermediate)[@"status"] isEqual:@"ok"]&&page.last,@"verified destination resumes");
        for(NSString *reason in @[@"verification_frame",@"verification_code",@"verification_prompt",@"untrusted page text"]){
            page.verificationReason=reason;
            NSDictionary *result=sendCommand(app,intermediate);
            NSCAssert([result[@"status"] isEqual:@"verification"]&&!session.agentID,@"active challenge releases control");
            NSCAssert([reason hasPrefix:@"verification_"]?[result[@"reason"] isEqual:reason]:!result[@"reason"],
                      @"only known verification reasons leave the browser");
            session.phase=@"agent";session.agentID=@"active";
        }
        page.verificationReason=nil;
        NSMutableDictionary *snapshot=[msg mutableCopy];
        snapshot[@"action"]=@"snapshot";
        snapshot[@"field"]=@"unsafe";
        NSCAssert([sendCommand(app,snapshot)[@"status"] isEqual:@"invalid_request"],@"snapshot cannot target a selector");
        [snapshot removeObjectForKey:@"field"];
        page.blockCapture=YES;
        NSCAssert(!sendCommand(app,snapshot)[@"jpeg"]&&!session.snapshots,@"no screenshot for private screens");
        page.blockCapture=NO;
        NSCAssert([sendCommand(app,snapshot)[@"jpeg"] isEqual:@"/9j/2Q=="]&&session.snapshots==1,@"one verified viewport returned");
        session.invalidateCapture=YES;
        NSCAssert(!sendCommand(app,snapshot)[@"jpeg"]&&!session.agentID,@"takeover cancels capture");
        session.phase=@"agent";session.agentID=@"active";session.invalidateCapture=NO;
        NSMutableDictionary *selected=[msg mutableCopy];
        selected[@"field"]=@"f0-000000000000000000000000";
        NSCAssert([sendCommand(app,selected)[@"status"] isEqual:@"ok"]&&[page.last[@"command"][@"field"] isEqual:selected[@"field"]],@"opaque navigation ID only");
        selected[@"field"]=@"#submit";
        NSCAssert([sendCommand(app,selected)[@"status"] isEqual:@"invalid_request"],@"no selector");
        NSMutableDictionary *control=[msg mutableCopy];
        control[@"action"]=@"interact";control[@"field"]=@"f0-000000000000000000000000";
        NSCAssert([sendCommand(app,control)[@"status"] isEqual:@"ok"]&&
            [page.last[@"command"][@"action"] isEqual:@"interact"]&&[page.last[@"command"] count]==2,@"fixed control by handle only");
        control[@"value"]=@"Submit";
        NSCAssert([sendCommand(app,control)[@"status"] isEqual:@"invalid_request"],@"no generic clicks");
        NSMutableDictionary *privacy=[msg mutableCopy];
        privacy[@"action"]=@"acknowledge_privacy";privacy[@"field"]=@"f0-aaaaaaaaaaaaaaaaaaaaaaaa";
        page.last=nil;
        NSCAssert([sendCommand(app,privacy)[@"status"] isEqual:@"input"]&&!page.last,@"no permission by default");
        void (^configure)(int,NSString *)=^(int revision,NSString *choice){
            NSDictionary *desk=@{@"board":@"board",@"revision":@(revision),@"pending":@{},@"memory":@[],
                                 @"defaults":@{@"privacyAcknowledgment":choice,@"requiredTerms":revision==3?@"Yes":@"",
                                               @"useVoluntary":revision==5?@"Yes":@""}};
            NSData *json=[NSJSONSerialization dataWithJSONObject:desk options:0 error:nil];
            ScreeningFile(folder,[[NSString alloc]initWithData:json encoding:NSUTF8StringEncoding],
                ^(id value,NSString *problem){NSCAssert(value&&!problem,@"save screening preference");});
        };
        configure(1,@"Yes");
        NSCAssert([sendCommand(app,privacy)[@"status"] isEqual:@"ok"]&&[page.last[@"privacyEnabled"] boolValue],@"enabled on live board");
        NSMutableDictionary *terms=[privacy mutableCopy];terms[@"action"]=@"accept_terms";
        NSCAssert([sendCommand(app,terms)[@"status"] isEqual:@"input"],@"privacy does not grant terms");
        NSCAssert([page.last[@"command"][@"field"] isEqual:privacy[@"field"]]&&[page.last[@"command"] count]==2,@"only the inspected field");
        privacy[@"value"]=@"Yes";page.last=nil;
        NSCAssert([sendCommand(app,privacy)[@"status"] isEqual:@"invalid_request"]&&!page.last,@"cannot choose arbitrary consent");
        [privacy removeObjectForKey:@"value"];
        configure(2,@"");
        NSCAssert([sendCommand(app,privacy)[@"status"] isEqual:@"input"]&&!page.last,@"revoked between calls");
        configure(3,@"");
        NSCAssert([sendCommand(app,terms)[@"status"] isEqual:@"ok"]&&[page.last[@"termsEnabled"] boolValue]&&
                  [page.last[@"termsSession"] length]&&![page.last[@"termsSession"] isEqual:session.agentID]&&
                  ![page.last[@"privacyEnabled"] boolValue],@"terms bound without exposing the session credential");
        terms[@"value"]=@"Yes";page.last=nil;
        NSCAssert([sendCommand(app,terms)[@"status"] isEqual:@"invalid_request"]&&!page.last,@"no caller-provided acceptance");
        [terms removeObjectForKey:@"value"];configure(4,@"");
        NSCAssert([sendCommand(app,terms)[@"status"] isEqual:@"input"]&&!page.last,@"terms revoked");
        NSMutableDictionary *identity=[msg mutableCopy];identity[@"action"]=@"fill_disability_identity";
        NSMutableDictionary *data=[board.binding mutableCopy];data[@"identityName"]=@"Sample Middle Applicant";
        board.binding=data;
        NSCAssert([sendCommand(app,identity)[@"status"] isEqual:@"input"]&&!page.last,@"requires voluntary autofill");
        configure(5,@"");
        identity[@"identityName"]=@"Caller name";
        NSCAssert([sendCommand(app,identity)[@"status"] isEqual:@"invalid_request"]&&!page.last,@"no caller name");
        [identity removeObjectForKey:@"identityName"];
        NSCAssert([sendCommand(app,identity)[@"status"] isEqual:@"ok"]&&
                  [page.last[@"command"][@"identityName"] isEqual:data[@"identityName"]]&&
                  [page.last[@"identitySession"] length]&&![page.last[@"identitySession"] isEqual:session.agentID],
                  @"use the trusted profile only");
        [fm removeItemAtURL:folder error:nil];
        page.last=nil;
        msg[@"value"]=@"arbitrary";
        NSCAssert([sendCommand(app,msg)[@"status"] isEqual:@"invalid_request"],@"advance has no selector or value");
        [msg removeObjectForKey:@"value"];
        msg[@"url"]=full;
        NSCAssert([sendCommand(app,msg)[@"status"] isEqual:@"unavailable"],@"accept only the mirrored link");
        msg[@"url"]=url;
        msg[@"action"]=@"submit";
        NSCAssert([sendCommand(app,msg)[@"status"] isEqual:@"invalid_request"],@"no submission action");
        msg[@"action"]=@"fill";
        page.URL=[NSURL URLWithString:@"https://other.example.org/job/123"];
        NSDictionary *blocked=sendCommand(app,msg);
        NSCAssert([blocked[@"status"] isEqual:@"outside"]&&[blocked[@"reason"] isEqual:@"host_changed"]&&
            ![blocked.description containsString:@"example.org"]&&!page.last,@"explain without sharing destination or fields");
        NSCAssert(!session.agentID,@"outside cancels the session");
        session.job=page.URL;
        NSCAssert([session canAttach:page.URL],@"direct vendor form accepts documents");
        page.URL=[NSURL URLWithString:@"https://other.example.org/job/124"];
        NSCAssert(![session canAttach:page.URL],@"another posting cannot receive the attachment");
        session.job=page.URL;
        OpenListing *listing=[OpenListing new];
        listing.browseOnly=YES;listing.web=(id)page;listing.job=page.URL;
        app.workdayWindows=[NSMutableSet setWithObject:listing];
        app.sessions=[NSMutableDictionary dictionary];
        NSDictionary *open=@{@"action":@"open",@"task":task,@"role":session.role,@"company":session.company,
                              @"url":page.URL.absoluteString,@"binding":@"current"};
        NSString *json=[[NSString alloc]initWithData:[NSJSONSerialization dataWithJSONObject:open options:0 error:nil]
                                         encoding:NSUTF8StringEncoding];
        [app browserMessage:json reply:^(id result,NSString *error){NSCAssert([result boolValue],@"manual open");}];
        NSCAssert(app.sessions[task]==listing&&listing.linked&&listing.web==(id)page,@"reuse open listing after queueing");
        puts("PASS native agent, URL binding, automatic vendor access and navigation isolation.");
    }
}
