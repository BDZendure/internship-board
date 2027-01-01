// Included inside BrowserSession. A single command can own a hidden window.
// Every WebKit callback is tied to that command and that same document.
- (void)finishAgent:(NSDictionary *)result pause:(NSString *)phase {
    void (^reply)(NSDictionary *)=self.agentReply;
    if(!reply)return;
    self.agentReply=nil;self.authNavigating=NO;
    if(![result[@"advanced"] boolValue]&&![result[@"reason"] isEqual:@"inspect_after_navigation"])
        self.redirectUntil=0;
    if(phase)[self pause:phase];
    reply(result);
}

- (BOOL)agentCurrent:(NSUInteger)epoch target:(NSURL *)target {
    if(!self.agentReply||self.epoch!=epoch)return NO;
    if(self.ended||self.window.visible||self.window.attachedSheet||![self.phase isEqual:@"agent"]){
        [self finishAgent:@{@"status":@"cancelled"} pause:@"manual"];
        return NO;
    }
    if(self.authNavigating&&![target isEqual:self.web.URL]&&PublicApplicationURL(self.web.URL)){
        [self finishAgent:@{@"status":@"pending",@"reason":@"inspect_after_navigation"} pause:nil];return NO;
    }
    NSString *issue=![self.profileSource.URL isEqual:self.boardURL]?@"board_changed":
        self.busy||![target isEqual:self.web.URL]?@"navigation_changed":
        !self.web.hasOnlySecureContent?@"insecure_content":[self routeIssue:target];
    if(issue){
        [self finishAgent:@{@"status":@"outside",@"reason":issue} pause:@"outside"];
        return NO;
    }
    return YES;
}

- (void)runAgentScript:(NSString *)script arguments:(NSDictionary *)args epoch:(NSUInteger)epoch
                 target:(NSURL *)target completion:(void (^)(NSDictionary *))done {
    if(![self agentCurrent:epoch target:target])return;
    [self.web callAsyncJavaScript:script arguments:args inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld
        completionHandler:^(id value,NSError *err){
            if(![self agentCurrent:epoch target:target])return;
            if(err||![value isKindOfClass:NSDictionary.class]||![value[@"status"] isKindOfClass:NSString.class]||
               ![NSJSONSerialization isValidJSONObject:value]){
                [self finishAgent:@{@"status":@"error",@"reason":@"page_unavailable"} pause:@"error"];
                return;
            }
            NSString *status=value[@"status"];
            if([status isEqual:@"signin"]&&SameWorkdayJob(self.job,target)){
                [self finishAgent:@{@"status":@"signin",@"reason":self.signInAttempted?@"check_account":@"sign_in"} pause:nil];return;
            }
            if([@[@"signin",@"verification",@"outside",@"history"] containsObject:status]){
                NSString *reason=value[@"reason"];
                NSArray *known=@[@"wrong_page",@"check_role",@"verification_required",@"verification_code",
                                 @"verification_frame",@"verification_prompt",@"check_history",@"sign_in"];
                if(reason&&[known containsObject:reason])[self finishAgent:@{@"status":status,@"reason":reason} pause:status];
                else [self finishAgent:@{@"status":status} pause:status];
                return;
            }
            done(value);
        }];
}

// Guard the exact hidden document on both sides of an asynchronous
// snapshot. A takeover, changed form or navigation discards the pixels.
- (void)agentSnapshot:(NSString *)script arguments:(NSDictionary *)args epoch:(NSUInteger)epoch target:(NSURL *)target {
    [self runAgentScript:script arguments:args epoch:epoch target:target completion:^(NSDictionary *before){
        if(![before[@"capture"] isEqual:@YES]||![before[@"masks"] isKindOfClass:NSArray.class]){
            [self finishAgent:@{@"status":@"input",@"reason":@"private_screen"} pause:nil];return;
        }
        [self captureWithMasks:before[@"masks"] reply:^(NSDictionary *image){
            if(![self agentCurrent:epoch target:target])return;
            if(![image[@"jpeg"] length]){
                [self finishAgent:@{@"status":@"input",@"reason":@"snapshot_unavailable"} pause:nil];return;
            }
            [self runAgentScript:script arguments:args epoch:epoch target:target completion:^(NSDictionary *after){
                if(![before isEqual:after]){
                    [self finishAgent:@{@"status":@"input",@"reason":@"viewport_changed"} pause:nil];return;
                }
                [self finishAgent:@{@"status":@"ok",@"jpeg":image[@"jpeg"],@"captured":image[@"captured"]} pause:nil];
            }];
        }];
    }];
}

- (void)agentAttach:(NSString *)inspect arguments:(NSDictionary *)args epoch:(NSUInteger)epoch target:(NSURL *)target {
    NSString *attach=[self portalScript:@"AttachResume"];
    if(!attach.length){[self finishAgent:@{@"status":@"error",@"reason":@"attachment_unavailable"} pause:@"error"];return;}
    // Validate the document and unique empty file input both before
    // requesting the PDF from the board and immediately before attaching.
    NSString *script=[NSString stringWithFormat:
        @"const page=(()=>{\n%@\n})();\n"
         "if(page.status!=='ok')return page;\n"
         "const result=(()=>{\n%@\n})();\n"
         "return {status:result==='skip'?'input':'ok',attachment:result};",inspect,attach];
    NSMutableDictionary *params=[args mutableCopy];
    BOOL transcript=[args[@"kind"] isEqual:@"transcript"];
    params[@"encoded"]=NSNull.null;
    [self runAgentScript:script arguments:params epoch:epoch target:target completion:^(NSDictionary *check){
        if(![check[@"attachment"] isEqual:@"ready"]){
            [self finishAgent:check pause:nil];return;
        }
        NSDictionary *request=@{@"task":self.taskID,@"jobURL":self.job.absoluteString,@"binding":self.binding,@"kind":args[@"kind"]};
        NSString *load=@"const matches=()=>browserRows().some(r=>r.task_id===task&&r.url===jobURL&&!r.duplicate&&r.binding===binding);"
                       "if(!matches())return null;const pdf=kind==='transcript'?await queuedTranscript(jobURL,task):await queuedResume(jobURL,task);return matches()?pdf:null;";
        [self.profileSource callAsyncJavaScript:load arguments:request inFrame:nil inContentWorld:WKContentWorld.pageWorld
            completionHandler:^(id pdf,NSError *error){
                if(![self agentCurrent:epoch target:target])return;
                if(error||![pdf isKindOfClass:NSString.class]||![pdf length]||[pdf length]>14000000){
                    [self finishAgent:@{@"status":@"input",@"reason":transcript?@"transcript_unavailable":@"resume_unavailable"} pause:nil];return;
                }
                params[@"encoded"]=pdf;
                [self runAgentScript:script arguments:params epoch:epoch target:target completion:^(NSDictionary *result){
                    [self finishAgent:result pause:nil];
                }];
            }];
    }];
}

- (NSString *)portalScript:(NSString *)name {
    // A running older Mac app still loads its original script on every
    // command. Use a separate resource for the new navigation protocol.
    if([name isEqual:@"PortalAgent"])name=@"PortalAgentV2";
    NSURL *file=[NSBundle.mainBundle URLForResource:name withExtension:@"js"];
    return file?[NSString stringWithContentsOfURL:file encoding:NSUTF8StringEncoding error:nil]:nil;
}

#include "WorkdayAgent.inc"

- (void)agentCommand:(NSDictionary *)command privacyEnabled:(BOOL)privacyEnabled termsEnabled:(BOOL)termsEnabled completion:(void (^)(NSDictionary *))done {
    NSString *action=command[@"action"];
    if(self.agentReply){done(@{@"status":@"busy"});return;}
    BOOL claim=[action isEqual:@"claim"];
    if(self.ended||self.window.visible||self.window.attachedSheet||
       (![self.phase isEqual:@"agent"]&&!(claim&&[@[@"parked",@"running",@"input",@"review",@"signin"] containsObject:self.phase]))){
        done(@{@"status":@"paused",@"phase":self.phase?:@"unavailable"});return;
    }
    if(claim){
        [self pause:@"agent"];
        self.agentBinding=nil;
    }else if(![@[@"inspect",@"snapshot",@"options",@"fill",@"advance",@"interact",@"acknowledge_privacy",@"accept_terms",@"fill_disability_identity",@"attach",@"attach_transcript",@"handoff",@"sign_in",@"create_account"] containsObject:action]){
        done(@{@"status":@"error",@"reason":@"unsupported_command"});return;
    }
    NSUInteger epoch=++self.epoch;
    __weak BrowserSession *owner=self;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,300*NSEC_PER_SEC),dispatch_get_main_queue(),^{
        if(owner.epoch==epoch&&[owner.phase isEqual:@"agent"])[owner pause:@"input"];
    });
    if(claim){done(@{@"status":@"ok",@"phase":@"agent"});return;}
    BOOL handoff=[action isEqual:@"handoff"];
    if(handoff&&![command[@"phase"] isEqual:@"review"]){
        NSString *next=command[@"phase"];
        if(![@[@"input",@"verification"] containsObject:next]){done(@{@"status":@"error",@"reason":@"invalid_phase"});return;}
        [self pause:next];
        done(@{@"status":@"ok",@"phase":next});return;
    }
    if(self.busy||!self.web.URL||self.web.loading){done(@{@"status":@"loading"});return;}
    if([action isEqual:@"inspect"]){
        if([self followListing]){done(@{@"status":@"loading"});return;}
        // Some redirects briefly commit a tracking or intermediate page.
        // Wait for a fresh inspect without reading that page or replaying Apply.
        if(self.redirectUntil>NSProcessInfo.processInfo.systemUptime&&[self.profileSource.URL isEqual:self.boardURL]&&
           self.web.hasOnlySecureContent&&PublicApplicationURL(self.web.URL)&&![self matchesJob:self.web.URL]){
            done(@{@"status":@"loading",@"reason":@"redirect_pending"});return;
        }
    }
    NSString *script=[self portalScript:@"PortalAgent"];
    if(!script.length){[self pause:@"error"];done(@{@"status":@"error",@"reason":@"adapter_unavailable"});return;}
    self.agentReply=done;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,8*NSEC_PER_SEC),dispatch_get_main_queue(),^{
        if(owner.epoch==epoch)[owner finishAgent:@{@"status":@"error",@"reason":@"timeout"} pause:@"input"];
    });
    NSURL *target=self.web.URL;
    if(![self agentCurrent:epoch target:target])return;
    if([action isEqual:@"sign_in"]||[action isEqual:@"create_account"]){
        [self agentAccount:[action isEqual:@"create_account"] epoch:epoch target:target];return;
    }
    // An approved navigation may commit before WebKit returns from the
    // isolated script. Retain ownership, but check the new URL before reads.
    if([action isEqual:@"advance"]){
        self.authNavigating=YES;
        self.redirectUntil=NSProcessInfo.processInfo.systemUptime+6;
    }
    BOOL transcript=[action isEqual:@"attach_transcript"];
    BOOL attach=transcript||[action isEqual:@"attach"];
    // The content world only needs an opaque per-claim tag. Keep the MCP
    // session credential in native code.
    if(!self.agentBinding)self.agentBinding=NSUUID.UUID.UUIDString;
    NSDictionary *args=@{@"expectedOrigin":[@"https://" stringByAppendingString:target.host.lowercaseString],
                         @"expectedPath":[NSURLComponents componentsWithURL:target resolvingAgainstBaseURL:NO].percentEncodedPath,
                         @"expectedHref":target.absoluteString,@"privacyEnabled":@(privacyEnabled),
                         @"termsEnabled":@(termsEnabled),@"termsSession":termsEnabled?self.agentBinding:@"",
                         @"identitySession":self.agentBinding,
                         @"generalPortal":@([self generalPortal]),
                         @"company":self.company,@"role":self.role,
                         @"kind":transcript?@"transcript":@"resume",
                         @"command":(attach||handoff)?@{@"action":@"inspect"}:command};
    if([action isEqual:@"snapshot"]){[self agentSnapshot:script arguments:args epoch:epoch target:target];return;}
    if(attach){[self agentAttach:script arguments:args epoch:epoch target:target];return;}
    [self runAgentScript:script arguments:args epoch:epoch target:target completion:^(NSDictionary *result){
        if(!handoff){[self finishAgent:result pause:nil];return;}
        BOOL ready=[result[@"status"] isEqual:@"ok"]&&[result[@"submitVisible"] boolValue]&&
                   [result[@"fields"] isKindOfClass:NSArray.class]&&[result[@"fields"] count]&&
                   [result[@"errors"] integerValue]==0;
        if(ready)for(NSDictionary *field in result[@"fields"]){
            if([field[@"invalid"] boolValue]||([field[@"required"] boolValue]&&![field[@"filled"] boolValue])){ready=NO;break;}
        }
        if(ready)[self finishAgent:@{@"status":@"ok",@"phase":@"review"} pause:@"review"];
        else [self finishAgent:@{@"status":@"input",@"reason":@"review_incomplete"} pause:@"input"];
    }];
}
