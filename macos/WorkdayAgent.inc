// All credential handling stays in the native host and the isolated Workday
// page. Return fixed outcomes only. A paused or replaced session loses the
// authority to activate a control, even if a previous stage filled the form.
- (BOOL)clickWorkdaySignIn:(NSDictionary *)point epoch:(NSUInteger)epoch target:(NSURL *)target {
    // A point may come only from the isolated sign-in adapter. No API accepts
    // arbitrary clicks. Never move the pointer, focus a window or post to NSApp.
    WKWebView *web=self.web;
    if(!self.signInAttempted||self.creationAttempted||!self.agentID||
       ![self agentCurrent:epoch target:target]||!SameWorkdayJob(self.job,target)||
       !self.window||web.window!=self.window||web.loading||web.hiddenOrHasHiddenAncestor||
       web.pageZoom!=1||web.magnification!=1||point.count!=4)return NO;
    for(NSString *key in @[@"x",@"y",@"width",@"height"]){
        NSNumber *n=point[key];
        if(![n isKindOfClass:NSNumber.class]||CFGetTypeID((__bridge CFTypeRef)n)==CFBooleanGetTypeID()||
           !isfinite(n.doubleValue)||n.doubleValue<=0||floor(n.doubleValue)!=n.doubleValue)return NO;
    }
    NSRect bounds=web.bounds;
    CGFloat x=[point[@"x"] doubleValue],y=[point[@"y"] doubleValue];
    if(fabs(bounds.size.width-[point[@"width"] doubleValue])>1||
       fabs(bounds.size.height-[point[@"height"] doubleValue])>1||
       x>=bounds.size.width-1||y>=bounds.size.height-1)return NO;
    NSPoint local=NSMakePoint(NSMinX(bounds)+x,web.flipped?NSMinY(bounds)+y:NSMaxY(bounds)-y);
    NSPoint location=[web convertPoint:local toView:nil];
    NSView *content=self.window.contentView;
    NSView *hit=[content hitTest:[content.superview convertPoint:location fromView:nil]];
    if(!hit||!(hit==web||[hit isDescendantOf:web]))return NO;
    NSTimeInterval now=NSProcessInfo.processInfo.systemUptime;
    NSEvent *(^event)(NSEventType)=^NSEvent *(NSEventType type){
        return [NSEvent mouseEventWithType:type location:location modifierFlags:0 timestamp:now
                              windowNumber:self.window.windowNumber context:nil eventNumber:0
                                clickCount:1 pressure:type==NSEventTypeLeftMouseDown?1:0];
    };
    NSEvent *down=event(NSEventTypeLeftMouseDown),*up=event(NSEventTypeLeftMouseUp);
    if(!down||!up)return NO;
    [web mouseDown:down];
    if(![self agentCurrent:epoch target:target]||web!=self.web||web.window!=self.window||web.loading)return NO;
    [web mouseUp:up];
    return YES;
}

- (void)accountStage:(NSString *)stage create:(BOOL)create epoch:(NSUInteger)epoch target:(NSURL *)target
             script:(NSString *)script login:(NSDictionary *)login remaining:(NSUInteger)remaining {
    if(![self agentCurrent:epoch target:target])return;
    BOOL carriesLogin=[stage isEqual:@"fill"]||[stage isEqual:@"activate"];
    NSDictionary *args=@{@"agentStage":stage,@"operation":create?@"create":@"signin",
        @"expectedOrigin":[@"https://" stringByAppendingString:target.host.lowercaseString],
        @"expectedPath":[NSURLComponents componentsWithURL:target resolvingAgainstBaseURL:NO].percentEncodedPath,
        @"nativeSignIn":@(!create&&[stage isEqual:@"activate"]),
        @"login":carriesLogin?login:NSNull.null};
    BOOL observing=[stage isEqual:@"observe"]||[stage isEqual:@"settled"];
    self.authNavigating=[stage isEqual:@"activate"]||observing;
    [self.web callAsyncJavaScript:script arguments:args inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld
        completionHandler:^(id outcome,NSError *err){
            if(![self agentCurrent:epoch target:target])return;
            if(!err&&!create&&[stage isEqual:@"activate"]&&[outcome isKindOfClass:NSDictionary.class]){
                if(![self clickWorkdaySignIn:outcome epoch:epoch target:target]){
                    if(self.epoch==epoch)[self finishAgent:@{@"status":@"input",@"reason":@"sign_in_control_changed"} pause:@"signin"];
                    return;
                }
                // Only the next observation can attest that the click arrived.
                outcome=@"sent";
            }
            if(err||![outcome isKindOfClass:NSString.class]){
                [self finishAgent:@{@"status":@"input",@"reason":@"check_account"} pause:@"signin"];return;
            }
            if([outcome isEqual:@"verification"]){
                [self finishAgent:@{@"status":@"verification",@"reason":@"verification_or_consent"} pause:@"verification"];return;
            }
            if([stage isEqual:@"prepare"]&&[outcome isEqual:@"ready"]){
                NSDictionary *pair=[[PortalStore new] read];
                if(!pair||(create&&![self.registrationEmail isEqual:pair[@"email"]])){
                    [self finishAgent:@{@"status":@"input",@"reason":@"check_saved_login"} pause:@"signin"];return;
                }
                self.registrationEmail=nil;
                // Once filling begins, never replay the operation in this window.
                if(create)self.creationAttempted=YES;else self.signInAttempted=YES;
                [self accountStage:@"fill" create:create epoch:epoch target:target script:script login:pair remaining:remaining];
                return;
            }
            if([stage isEqual:@"fill"]&&[outcome isEqual:@"filled"]){
                dispatch_after(dispatch_time(DISPATCH_TIME_NOW,180*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
                    [self accountStage:@"activate" create:create epoch:epoch target:target script:script login:login remaining:remaining];
                });
                return;
            }
            if(observing){
                NSDictionary *reasons=@{@"click_missed":@"sign_in_click_missed",@"unconfirmed":@"sign_in_no_response",
                                        @"waiting":@"sign_in_processing"};
                if(!create&&reasons[outcome]){
                    [self finishAgent:@{@"status":@"pending",@"reason":reasons[outcome]} pause:nil];return;
                }
                if(!create&&[stage isEqual:@"observe"]&&!remaining&&[outcome isEqual:@"pending"]&&!self.web.loading){
                    [self accountStage:@"settled" create:NO epoch:epoch target:target script:script login:login remaining:0];
                    return;
                }
                NSDictionary *registration=@{@"missing":@"account_not_found",@"failed":@"sign_in_failed",
                                             @"unchanged":@"sign_in_unchanged"};
                if(!create&&registration[outcome]&&!self.web.loading&&
                   (![outcome isEqual:@"unchanged"]||[stage isEqual:@"settled"])){
                    self.registrationEmail=login[@"email"];
                    [self finishAgent:@{@"status":registration[outcome],@"reason":@"creation_available"} pause:nil];return;
                }
                if([outcome isEqual:@"inspect"]||([outcome isEqual:@"pending"]&&!remaining)){
                    [self finishAgent:@{@"status":@"pending",@"reason":@"inspect_account_result"} pause:nil];return;
                }
            }
            if(([stage isEqual:@"activate"]&&[outcome isEqual:@"sent"])||
               ([stage isEqual:@"observe"]&&[outcome isEqual:@"pending"]&&remaining)){
                // Only observe the result. Never resubmit on a delayed response.
                dispatch_after(dispatch_time(DISPATCH_TIME_NOW,300*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
                    [self accountStage:@"observe" create:create epoch:epoch target:target script:script
                                 login:@{@"email":login[@"email"]} remaining:remaining-1];
                });
                return;
            }
            NSString *reason=[outcome isEqual:@"obstructed"]?@"sign_in_control_changed":
                [outcome isEqual:@"rejected"]?@"account_error":
                [outcome isEqual:@"occupied"]?@"occupied_form":@"check_account";
            [self finishAgent:@{@"status":@"input",@"reason":reason} pause:@"signin"];
        }];
}

// Start at the queued posting or its current login view. PortalStep can choose
// only the posting's Apply and Apply Manually links in this mode. No profile
// or credentials are supplied to this probe.
- (void)accountEntry:(BOOL)create epoch:(NSUInteger)epoch target:(NSURL *)target remaining:(NSUInteger)remaining {
    if(![self agentCurrent:epoch target:target])return;
    NSString *script=[self portalScript:@"PortalStep"];
    if(!script.length){[self finishAgent:@{@"status":@"error"} pause:@"error"];return;}
    NSDictionary *args=@{@"expectedOrigin":[@"https://" stringByAppendingString:target.host.lowercaseString],
        @"expectedPath":[NSURLComponents componentsWithURL:target resolvingAgainstBaseURL:NO].percentEncodedPath,
        @"accountEntry":@YES,@"workday":@YES,@"company":self.company,@"role":self.role,@"verified":@(self.verified),
        @"applyClicked":@(self.applyClicked||create),@"manualClicked":@(self.manualClicked||create),@"profile":NSNull.null};
    self.authNavigating=YES;
    [self.web callAsyncJavaScript:script arguments:args inFrame:nil inContentWorld:WKContentWorld.defaultClientWorld
        completionHandler:^(id result,NSError *error){
            if(![self agentCurrent:epoch target:target])return;
            self.authNavigating=NO;
            if(error||![result isKindOfClass:NSString.class]){
                [self finishAgent:@{@"status":@"input",@"reason":@"check_portal"} pause:@"input"];return;
            }
            if([result isEqual:@"signin"]){
                NSString *account=[self portalScript:@"WorkdayLogin"];
                if(!account.length){[self finishAgent:@{@"status":@"error"} pause:@"error"];return;}
                [self accountStage:@"prepare" create:create epoch:epoch target:target script:account login:nil remaining:12];return;
            }
            if([@[@"outside",@"history",@"verification",@"error"] containsObject:result]){
                [self finishAgent:@{@"status":result} pause:result];return;
            }
            if([result isEqual:@"manual"]){
                self.manualClicked=YES;
                [self finishAgent:@{@"status":@"pending",@"reason":@"inspect_after_navigation"} pause:nil];return;
            }
            if(remaining&&[@[@"verified",@"apply",@"wait"] containsObject:result]){
                if([result isEqual:@"verified"])self.verified=YES;
                if([result isEqual:@"apply"])self.applyClicked=YES;
                dispatch_after(dispatch_time(DISPATCH_TIME_NOW,120*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
                    [self accountEntry:create epoch:epoch target:target remaining:remaining-1];
                });
                return;
            }
            [self finishAgent:@{@"status":@"input",@"reason":@"inspect_application"} pause:nil];
        }];
}

- (void)agentAccount:(BOOL)create epoch:(NSUInteger)epoch target:(NSURL *)target {
    if(!SameWorkdayJob(self.job,target)){
        [self finishAgent:@{@"status":@"outside"} pause:@"outside"];return;
    }
    if(create?(!self.registrationEmail||self.creationAttempted):self.signInAttempted){
        [self finishAgent:@{@"status":@"input",@"reason":create?@"registration_unavailable":@"already_attempted"} pause:nil];return;
    }
    [self accountEntry:create epoch:epoch target:target remaining:8];
}
