// These methods belong to BoardApp. The local board is the sole source of live bindings.
// Listings outside the queue are isolated too, without access to saved data.
- (void)browseListing:(NSURL *)job {
    if(!PublicApplicationURL(job))return;
    for(WorkdayWindow *other in self.workdayWindows){
        if([other.job isEqual:job]){[other present];return;}
    }
    BrowserSession *portal=[BrowserSession new];
    portal.browseOnly=YES;
    [self.workdayWindows addObject:portal];
    __weak BoardApp *owner=self;
    portal.closed=^(WorkdayWindow *closed){[owner.workdayWindows removeObject:closed];};
    [portal show:job];
}
- (void)browserMessage:(NSString *)body reply:(void (^)(id,NSString *))reply {
    NSDictionary *m=[NSJSONSerialization JSONObjectWithData:[body dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
    if(![m isKindOfClass:NSDictionary.class]){reply(nil,@"Invalid request");return;}
    NSString *action=m[@"action"],*key=m[@"task"];
    if([action isEqual:@"browse"]){
        NSURL *job=[m[@"url"] isKindOfClass:NSString.class]?[NSURL URLWithString:m[@"url"]]:nil;
        if(!PublicApplicationURL(job)){reply(nil,@"Expected a public HTTPS page");return;}
        [self browseListing:job];reply(@YES,nil);return;
    }
    if([action isEqual:@"poll"]){
        NSDictionary *active=m[@"active"];
        if(![active isKindOfClass:NSDictionary.class]||![m[@"board"] isKindOfClass:NSString.class]){
            reply(nil,@"Invalid board");return;
        }
        NSMutableDictionary *phases=[NSMutableDictionary dictionary];
        int count=0;
        for(BrowserSession *session in self.sessions.allValues){
            NSString *task=session.taskID;
            if(![session.binding isEqual:active[task]]&&![session.phase isEqual:@"stale"]){
                [session pause:@"stale"];
            }
            if([session.phase isEqual:@"running"])[session tick];
            phases[task]=session.phase;
            if(![@[@"manual",@"parked",@"running",@"agent",@"stale"] containsObject:session.phase])count++;
        }
        if(count>self.attention)[NSApp requestUserAttention:NSInformationalRequest];
        if(count!=self.attention)NSApp.dockTile.badgeLabel=count?[NSString stringWithFormat:@"%d",count]:nil;
        self.attention=count;
        [self.channel publish:phases board:m[@"board"]];
        [self.channel takeAgentRequest:^(NSDictionary *request,AgentReply done){
            [self handleAgent:request reply:done];
        }];
        reply(@{@"sessions":phases,@"requests":[self.channel takeRequests]},nil);
        return;
    }
    if(![key isKindOfClass:NSString.class]||[key rangeOfString:@"^[0-9a-f]{32}$" options:NSRegularExpressionSearch].location==NSNotFound){
        reply(nil,@"Expected a queued task");return;
    }
    BrowserSession *session=self.sessions[key];
    // Dashboard-only request. Never put pixels in the shared heartbeat or MCP.
    if([action isEqual:@"preview"]){
        if(!session||![session.binding isEqual:m[@"binding"]]||![self.web.URL isEqual:self.board]||
           !(self.window.occlusionState&NSWindowOcclusionStateVisible)){
            reply(@{},nil);return;
        }
        [session preview:^(NSDictionary *image){
            reply(self.sessions[key]==session&&[self.web.URL isEqual:self.board]?image:@{},nil);
        }];
        return;
    }
    if([action isEqual:@"end"]&&session){
        if(session.window.attachedSheet){reply(nil,@"Finish the open dialog first.");return;}
        session.ended=YES;
        [session pause:@"ended"];
        [session.window close];
        reply(@YES,nil);return;
    }
    if([action isEqual:@"showHandoff"]){
        // An assistant request can arrive after the user has resumed a draft.
        // Check the live phase again immediately before presenting the window.
        if(!session||session.window.visible||session.ended||session.busy||
           ![@[@"verification",@"review"] containsObject:session.phase]||
           ![session.phase isEqual:m[@"phase"]]||![session.binding isEqual:m[@"binding"]]){
            reply(nil,@"Handoff is no longer current.");return;
        }
        [session present];reply(@YES,nil);return;
    }
    if(session){
        if([action isEqual:@"show"])[session present];
        else if([action isEqual:@"park"])[session windowShouldClose:session.window];
        else if([action isEqual:@"resume"]&&![session.phase isEqual:@"stale"])[session resumeBackground:nil];
        else {reply(nil,@"Session already open");return;}
        reply(@YES,nil);return;
    }
    if(![@[@"prepare",@"open"] containsObject:action]||![m[@"url"] isKindOfClass:NSString.class]||
       ![m[@"company"] isKindOfClass:NSString.class]||![m[@"role"] isKindOfClass:NSString.class]||
       ![m[@"binding"] isKindOfClass:NSString.class]){
        reply(nil,@"No active application");return;
    }
    NSURL *job=[NSURL URLWithString:m[@"url"]];
    if(!PublicApplicationURL(job)){reply(nil,@"Expected a public HTTPS job link");return;}
    for(WorkdayWindow *other in self.workdayWindows){
        if([other.job isEqual:job]){
            if(other.browseOnly&&[other isKindOfClass:BrowserSession.class]&&[action isEqual:@"open"]&&!other.window.attachedSheet){
                session=(BrowserSession *)other;break;
            }
            if([action isEqual:@"open"]){[other present];reply(@YES,nil);}
            else reply(nil,@"Portal already open");
            return;
        }
    }
    if(!session)session=[BrowserSession new];
    session.taskID=key;session.job=job;session.company=m[@"company"];session.role=m[@"role"];
    session.binding=m[@"binding"];session.profileSource=self.web;session.boardURL=self.board;
    self.sessions[key]=session;
    [self.workdayWindows addObject:session];
    __weak BoardApp *owner=self;
    session.closed=^(WorkdayWindow *window){
        [owner.workdayWindows removeObject:window];
        [owner.sessions removeObjectForKey:key];
    };
    [session startHidden:[action isEqual:@"prepare"]];
    reply(@YES,nil);
}
- (BOOL)windowShouldClose:(NSWindow *)sender {
    if(sender==self.window&&self.sessions.count){
        [self.window orderOut:nil];return NO;
    }
    return YES;
}
- (BOOL)applicationShouldHandleReopen:(NSApplication *)app hasVisibleWindows:(BOOL)visible {
    [self.window makeKeyAndOrderFront:nil];
    return YES;
}
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)app {
    if(!self.sessions.count)return NSTerminateNow;
    NSAlert *a=[NSAlert new];
    a.messageText=@"Quit and close application windows?";
    a.informativeText=@"Unsaved form entries may be lost. Hide the app with ⌘H to keep the forms open.";
    [a addButtonWithTitle:@"Keep open"];[a addButtonWithTitle:@"Quit"];
    return a.runModal==NSAlertSecondButtonReturn?NSTerminateNow:NSTerminateCancel;
}
- (void)applicationWillTerminate:(NSNotification *)notification {
    [self.channel publish:@{} board:@""];
}

// Read both independent preferences from the active board, never from MCP.
- (NSDictionary *)applicationDefaultsForBoard:(NSString *)board {
    __block NSDictionary *defaults=nil;
    ScreeningFile(self.board.URLByDeletingLastPathComponent,@"",^(id raw,NSString *error){
        if(error||![raw isKindOfClass:NSString.class]||![raw length])return;
        id desk=[NSJSONSerialization JSONObjectWithData:[raw dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
        if([desk isKindOfClass:NSDictionary.class]&&[desk[@"board"] isEqual:board]&&
           [desk[@"defaults"] isKindOfClass:NSDictionary.class])defaults=desk[@"defaults"];
    });
    return defaults;
}
// Resolve from the trusted board again for every command. A caller never supplies
// a target URL, a selector, JavaScript, a local path or a submit operation.
- (void)handleAgent:(NSDictionary *)request reply:(AgentReply)done {
    NSString *key=request[@"task"],*action=request[@"action"];
    if(![key isKindOfClass:NSString.class]||key.length!=32||
       [key rangeOfString:@"[^0-9a-f]" options:NSRegularExpressionSearch].location!=NSNotFound||
       ![@[@"claim",@"inspect",@"snapshot",@"fill",@"options",@"advance",@"interact",@"acknowledge_privacy",@"accept_terms",@"fill_disability_identity",@"attach",@"attach_transcript",@"handoff",@"sign_in",@"create_account"] containsObject:action]||
       ![self.web.URL isEqual:self.board]){
        done(@{@"status":@"invalid_request"});return;
    }
    BOOL account=[action isEqual:@"sign_in"]||[action isEqual:@"create_account"];
    BOOL privacy=[action isEqual:@"acknowledge_privacy"];
    BOOL terms=[action isEqual:@"accept_terms"];
    BOOL identity=[action isEqual:@"fill_disability_identity"];
    BOOL control=[action isEqual:@"interact"]||terms;
    if(privacy||control||identity||account||[action isEqual:@"snapshot"]||[action isEqual:@"advance"]||[action isEqual:@"attach_transcript"]||[action isEqual:@"attach"]){
        NSSet *keys=[NSSet setWithArray:@[@"id",@"board",@"task",@"url",@"company",@"role",@"session",@"action"]];
        if(privacy||control||([action isEqual:@"advance"]&&request[@"field"])){
            if(![request[@"field"] isKindOfClass:NSString.class]||[request[@"field"] length]>80||
               [request[@"field"] rangeOfString:@"^f[0-9]+-[0-9a-f]{24}$" options:NSRegularExpressionSearch].location==NSNotFound){
                done(@{@"status":@"invalid_request"});return;
            }
            keys=[keys setByAddingObject:@"field"];
        }
        if(![keys isEqualToSet:[NSSet setWithArray:request.allKeys]]||![request[@"session"] isKindOfClass:NSString.class]){
            done(@{@"status":@"invalid_request"});return;
        }
    }
    BOOL claim=[action isEqual:@"claim"];
    BrowserSession *prior=self.sessions[key];
    if((claim&&prior.agentID)||(!claim&&![prior.agentID isEqual:request[@"session"]])){
        if(claim)done(@{@"status":@"busy"});
        else done(@{@"status":@"expired",@"reason":prior?@"session_released":@"window_closed",@"phase":prior.phase?:@"unavailable"});
        return;
    }
    NSUInteger epoch=prior.epoch;
    NSTimeInterval start=NSProcessInfo.processInfo.systemUptime;
    [self.web callAsyncJavaScript:@"return browserAgentTarget(task,action)" arguments:@{@"task":key,@"action":action}
        inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:^(id data,NSError *error){
        if(error||![data isKindOfClass:NSDictionary.class]||![data[@"task"] isEqual:key]||
           ![data[@"board"] isEqual:request[@"board"]]||![(data[@"publicURL"]?:data[@"url"]) isEqual:request[@"url"]]||
           ![data[@"company"] isEqual:request[@"company"]]||![data[@"role"] isEqual:request[@"role"]]||
           ![self.web.URL isEqual:self.board]||prior!=self.sessions[key]||prior.epoch!=epoch||
           NSProcessInfo.processInfo.systemUptime-start>2||(prior&&![prior.binding isEqual:data[@"binding"]])){
            done(@{@"status":@"unavailable",@"reason":@"check_queue_or_sharing"});return;
        }
        if(claim&&!prior){
            __block BOOL created=NO;
            NSString *body=[[NSString alloc]initWithData:[NSJSONSerialization dataWithJSONObject:data options:0 error:nil]
                                                 encoding:NSUTF8StringEncoding];
            [self browserMessage:body reply:^(id ok,NSString *message){created=[ok boolValue];}];
            if(!created){done(@{@"status":@"unavailable",@"reason":@"check_portal_window"});return;}
        }
        BrowserSession *session=self.sessions[key];
        if(!session){done(@{@"status":@"expired"});return;}
        NSMutableDictionary *command=[@{@"action":action} mutableCopy];
        for(NSString *param in @[@"field",@"value",@"phase"]){
            id value=request[param];
            if(value&&![value isKindOfClass:NSString.class]){done(@{@"status":@"invalid_request"});return;}
            if(value)command[param]=value;
        }
        BOOL inspect=[action isEqual:@"inspect"];
        NSDictionary *settings=(inspect||privacy||terms||identity||[action isEqual:@"advance"])?
            [self applicationDefaultsForBoard:data[@"board"]]:nil;
        if(identity){
            if(![settings[@"useVoluntary"] isEqual:@"Yes"]||![data[@"identityName"] isKindOfClass:NSString.class]||
               ![data[@"identityName"] length]){
                done(@{@"status":@"input",@"reason":@"check_disclosure_profile"});return;
            }
            command[@"identityName"]=data[@"identityName"];
        }
        BOOL privacyEnabled=(privacy||inspect)&&[settings[@"privacyAcknowledgment"] isEqual:@"Yes"];
        BOOL termsEnabled=[settings[@"requiredTerms"] isEqual:@"Yes"];
        if(terms&&!termsEnabled){
            done(@{@"status":@"input",@"reason":@"required_terms_disabled"});return;
        }
        if(privacy&&!privacyEnabled){
            done(@{@"status":@"input",@"reason":@"privacy_acknowledgment_disabled"});return;
        }
        [session agentCommand:command privacyEnabled:privacyEnabled termsEnabled:termsEnabled completion:^(NSDictionary *result){
            if(claim&&[result[@"status"] isEqual:@"ok"]){
                session.agentID=NSUUID.UUID.UUIDString;
                done(@{@"status":@"ok",@"phase":@"agent",@"session":session.agentID});
            }else done(result);
        }];
    }];
}
