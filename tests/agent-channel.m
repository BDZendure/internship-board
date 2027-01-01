#import <Foundation/Foundation.h>
#import "../macos/BrowserChannel.m"

int main(int argc,const char *argv[]) {
    @autoreleasepool {
        if(argc!=2)return 1;
        BrowserChannel *channel=[BrowserChannel new];
        channel.folder=[NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[1]]];
        [channel publish:@{} board:@"fixture"];
        __block NSUInteger actionIndex=0;
        NSTimer *timer=[NSTimer scheduledTimerWithTimeInterval:0.05 repeats:YES block:^(NSTimer *t){
            [channel takeAgentRequest:^(NSDictionary *request,AgentReply done){
                NSArray *actions=@[@"sign_in",@"create_account",@"attach_transcript",@"inspect",@"advance",@"snapshot"];
                if(actionIndex<actions.count){
                    NSSet *expected=[NSSet setWithArray:@[@"id",@"board",@"task",@"url",@"company",@"role",@"session",@"action"]];
                    if(![expected isEqualToSet:[NSSet setWithArray:request.allKeys]]||
                       ![request[@"action"] isEqual:actions[actionIndex]])exit(1);
                    if([request[@"action"] isEqual:@"attach_transcript"])done(@{@"status":@"ok",@"attachment":@"attached"});
                    else if([request[@"action"] isEqual:@"inspect"])done(@{@"status":@"ok",@"advance":@"Next"});
                    else if([request[@"action"] isEqual:@"advance"])done(@{@"status":@"pending"});
                    else if([request[@"action"] isEqual:@"snapshot"])done(@{@"status":@"ok",@"jpeg":@"/9j/2Q==",@"captured":@123});
                    else done(@{@"status":actionIndex?@"verification":@"account_not_found"});
                    actionIndex++;
                    return;
                }
                NSString *value=request[@"value"];
                if(![request[@"action"] isEqual:@"fill"]||![value isEqual:[@"x" stringByPaddingToLength:10000 withString:@"x" startingAtIndex:0]])
                    exit(1);
                done(@{@"status":@"ok",@"data":[value stringByPaddingToLength:100000 withString:@"y" startingAtIndex:0]});
                dispatch_after(dispatch_time(DISPATCH_TIME_NOW,1*NSEC_PER_SEC),dispatch_get_main_queue(),^{exit(0);});
                [t invalidate];
            }];
        }];
        [[NSRunLoop currentRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:12]];
        [timer invalidate];
    }
    return 2;
}
