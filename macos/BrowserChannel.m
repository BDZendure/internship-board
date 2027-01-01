// Local MCP handoff. Only fixed actions and opaque queue IDs cross this channel.
// No web listener, remote debugging endpoint, profile data or employer URLs.
#import <sys/stat.h>
#import <unistd.h>
@interface BrowserChannel : NSObject
@property(nonatomic,strong) NSURL *folder;
@property(nonatomic,copy) NSString *instance,*last;
@property(nonatomic,strong) NSDate *written;
@end
@implementation BrowserChannel
- (instancetype)init {
    if((self=[super init]))self.instance=NSUUID.UUID.UUIDString;
    return self;
}
- (NSURL *)stateFile {return [self.folder URLByAppendingPathComponent:@".browser-live.json"];}
- (void)publish:(NSDictionary *)sessions board:(NSString *)board {
    NSDictionary *value=@{@"board":board,@"sessions":sessions,@"instance":self.instance,@"agentVersion":@1,@"workdayAuthVersion":@1,@"registrationFallbackVersion":@1,@"transcriptVersion":@1,@"universalVersion":@1,@"privacyVersion":@1,@"backgroundVersion":@1,@"termsVersion":@1,@"identityVersion":@1,@"snapshotVersion":@1,@"navigationVersion":@1};
    NSData *data=[NSJSONSerialization dataWithJSONObject:value options:NSJSONWritingSortedKeys error:nil];
    NSString *text=[[NSString alloc]initWithData:data encoding:NSUTF8StringEncoding];
    if(!text||([self.last isEqual:text]&&self.written.timeIntervalSinceNow > -5))return;
    NSURL *temp=[self.folder URLByAppendingPathComponent:[@".browser-tmp-" stringByAppendingString:NSUUID.UUID.UUIDString]];
    int fd=open(temp.fileSystemRepresentation,O_WRONLY|O_CREAT|O_EXCL,0600);
    if(fd<0)return;
    BOOL ok=write(fd,data.bytes,data.length)==(ssize_t)data.length;
    close(fd);
    if(ok&&rename(temp.fileSystemRepresentation,self.stateFile.fileSystemRepresentation)==0){
        self.last=text;self.written=NSDate.date;
    }else unlink(temp.fileSystemRepresentation);
}
- (NSArray *)takeRequests {
    NSURL *file=[self.folder URLByAppendingPathComponent:@".browser-requests.json"];
    if(![NSFileManager.defaultManager fileExistsAtPath:file.path])return @[];
    int lock=open(self.folder.fileSystemRepresentation,O_RDONLY|O_DIRECTORY);
    if(lock<0)return @[];
    if(flock(lock,LOCK_EX|LOCK_NB)){close(lock);return @[];}
    int fd=open(file.fileSystemRepresentation,O_RDONLY|O_NOFOLLOW|O_NONBLOCK);
    struct stat st;
    NSMutableArray *result=[NSMutableArray array];
    if(fd>=0&&!fstat(fd,&st)&&S_ISREG(st.st_mode)&&st.st_uid==getuid()&&!(st.st_mode&077)&&st.st_size<=65536){
        NSFileHandle *h=[[NSFileHandle alloc]initWithFileDescriptor:fd closeOnDealloc:NO];
        NSData *data=[h readDataToEndOfFileAndReturnError:nil];
        id entries=data?[NSJSONSerialization JSONObjectWithData:data options:0 error:nil]:nil;
        if(unlink(file.fileSystemRepresentation)==0&&[entries isKindOfClass:NSArray.class]){
            for(id row in entries){
                if(![row isKindOfClass:NSDictionary.class]||![self.instance isEqual:row[@"instance"]]||
                   ![row[@"expires"] isKindOfClass:NSNumber.class]||[row[@"expires"] doubleValue]<NSDate.date.timeIntervalSince1970||
                   ![row[@"task"] isKindOfClass:NSString.class]||![@[@"prepare",@"show"] containsObject:row[@"action"]])continue;
                if([row[@"action"] isEqual:@"show"]){
                    if(![@[@"review",@"verification"] containsObject:row[@"phase"]?:@""])continue;
                    [result addObject:@{@"task":row[@"task"],@"action":@"show",@"phase":row[@"phase"]}];
                }else [result addObject:@{@"task":row[@"task"],@"action":@"prepare"}];
            }
        }
    }
    if(fd>=0)close(fd);
    close(lock);
    return result;
}
@end

#import "AgentChannel.m"
