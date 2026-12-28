#import <Foundation/Foundation.h>
#import "../macos/BrowserChannel.m"

int main(void) {
    @autoreleasepool {
        BrowserChannel *channel=[BrowserChannel new];
        NSFileManager *fm=NSFileManager.defaultManager;
        channel.folder=[NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:NSUUID.UUID.UUIDString]];
        NSCAssert([fm createDirectoryAtURL:channel.folder withIntermediateDirectories:NO attributes:nil error:nil],@"temporary folder");
        @try {
            NSString *task=@"0123456789abcdef0123456789abcdef";
            [channel publish:@{task:@"review"} board:@"test"];
            NSDictionary *state=[NSJSONSerialization JSONObjectWithData:[NSData dataWithContentsOfURL:channel.stateFile] options:0 error:nil];
            NSCAssert([state[@"sessions"][task] isEqual:@"review"],@"live state");
            NSCAssert([state[@"universalVersion"] isEqual:@1],@"native browser capability");
            NSCAssert([state[@"backgroundVersion"] isEqual:@1],@"hidden controls capability");
            struct stat st;
            NSCAssert(!stat(channel.stateFile.fileSystemRepresentation,&st)&&!(st.st_mode&077),@"private file");
            NSURL *req=[channel.folder URLByAppendingPathComponent:@".browser-requests.json"];
            NSNumber *expiry=@(NSDate.date.timeIntervalSince1970+10);
            NSArray *batch=@[@{@"task":task,@"action":@"prepare",@"instance":channel.instance,@"expires":expiry},
                             @{@"task":task,@"action":@"show",@"instance":channel.instance,@"expires":expiry},
                             @{@"task":task,@"action":@"show",@"instance":channel.instance,@"phase":@"agent",@"expires":expiry},
                             @{@"task":task,@"action":@"show",@"instance":channel.instance,@"phase":@"verification",@"expires":expiry},
                             @{@"task":task,@"action":@"show",@"instance":@"old",@"expires":expiry},
                             @{@"task":task,@"action":@"show",@"instance":channel.instance,@"expires":@0},
                             @{@"task":task,@"action":@"submit",@"instance":channel.instance,@"expires":expiry}];
            NSData *data=[NSJSONSerialization dataWithJSONObject:batch options:0 error:nil];
            NSCAssert([data writeToURL:req atomically:YES]&&!chmod(req.fileSystemRepresentation,0600),@"write batch");
            NSArray *requests=channel.takeRequests;
            NSCAssert(requests.count==2&&[requests[0][@"action"] isEqual:@"prepare"]&&
                      [requests[1][@"phase"] isEqual:@"verification"],@"only current, scoped requests");
            NSCAssert(!channel.takeRequests.count,@"no replay");
            puts("PASS native browser handoff, private storage, expiry and restart protection.");
        } @finally {
            [fm removeItemAtURL:channel.folder error:nil];
        }
    }
    return 0;
}
