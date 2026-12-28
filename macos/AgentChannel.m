// The request file contains only a nonce and expiry. Form data travels through
// two private FIFOs and is never persisted in the status or request files.
#import <poll.h>
#import <sys/stat.h>
#import <unistd.h>
#import <errno.h>
#import <fcntl.h>

static int AgentPipe(NSURL *url,int flags) {
    int fd=open(url.fileSystemRepresentation,flags|O_NOFOLLOW|O_NONBLOCK|O_CLOEXEC);
    if(fd<0)return -1;
    struct stat st;
    if(fstat(fd,&st)||!S_ISFIFO(st.st_mode)||st.st_uid!=getuid()||(st.st_mode&077)){
        close(fd);return -1;
    }
    return fd;
}
static NSData *ReadAgentPacket(int fd) {
    NSMutableData *data=[NSMutableData data];
    NSTimeInterval until=NSProcessInfo.processInfo.systemUptime+2;
    while(data.length<=65536&&NSProcessInfo.processInfo.systemUptime<until){
        struct pollfd p={fd,POLLIN,0};
        int ready=poll(&p,1,200);
        if(ready<0&&errno==EINTR)continue;
        if(ready<0||(ready&&!(p.revents&POLLIN)))return nil;
        if(!ready)continue;
        char buf[4096];
        ssize_t n=read(fd,buf,sizeof buf);
        if(n<=0)return nil;
        [data appendBytes:buf length:(NSUInteger)n];
        if(buf[n-1]=='\n')return data.length<=65536?data:nil;
    }
    return nil;
}
static void AgentRespond(int fd,NSDictionary *response) {
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{
        NSData *data=[NSJSONSerialization dataWithJSONObject:response options:0 error:nil];
        if(!data||data.length>250000)data=[@"{\"status\":\"error\",\"reason\":\"response_size\"}" dataUsingEncoding:NSUTF8StringEncoding];
        NSMutableData *packet=[data mutableCopy];
        [packet appendBytes:"\n" length:1];
        NSUInteger sent=0;
        NSTimeInterval until=NSProcessInfo.processInfo.systemUptime+2;
        while(sent<packet.length&&NSProcessInfo.processInfo.systemUptime<until){
            struct pollfd p={fd,POLLOUT,0};
            if(poll(&p,1,250)<=0||!(p.revents&POLLOUT))break;
            ssize_t n=write(fd,(const char *)packet.bytes+sent,MIN(4096,packet.length-sent));
            if(n<=0)break;
            sent+=(NSUInteger)n;
        }
        close(fd);
    });
}
typedef void (^AgentReply)(NSDictionary *);
typedef void (^AgentHandler)(NSDictionary *,AgentReply);
@implementation BrowserChannel (Agent)
- (void)takeAgentRequest:(AgentHandler)handler {
    NSURL *file=[self.folder URLByAppendingPathComponent:@".browser-agent.json"];
    int fd=open(file.fileSystemRepresentation,O_RDONLY|O_NONBLOCK|O_NOFOLLOW|O_CLOEXEC);
    if(fd<0)return;
    struct stat st;
    char buf[512];
    ssize_t n=(!fstat(fd,&st)&&S_ISREG(st.st_mode)&&st.st_uid==getuid()&&!(st.st_mode&077)&&st.st_size<=512)
        ?read(fd,buf,sizeof buf):0;
    close(fd);
    if(n<=0)return;
    id meta=[NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:buf length:n] options:0 error:nil];
    if(![meta isKindOfClass:NSDictionary.class]||![self.instance isEqual:meta[@"instance"]]||
       ![meta[@"expires"] isKindOfClass:NSNumber.class]||![meta[@"id"] isKindOfClass:NSString.class]||
       [meta[@"id"] length]!=32||[meta[@"id"] rangeOfString:@"[^0-9a-f]" options:NSRegularExpressionSearch].location!=NSNotFound)return;
    double expires=[meta[@"expires"] doubleValue];
    if(unlink(file.fileSystemRepresentation)||expires<NSDate.date.timeIntervalSince1970||expires>NSDate.date.timeIntervalSince1970+15)return;
    NSString *prefix=[@".browser-pipe-" stringByAppendingString:meta[@"id"]];
    NSURL *input=[self.folder URLByAppendingPathComponent:[prefix stringByAppendingString:@".in"]];
    NSURL *output=[self.folder URLByAppendingPathComponent:[prefix stringByAppendingString:@".out"]];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{
        int inFD=AgentPipe(input,O_RDONLY);
        if(inFD<0)return;
        NSData *packet=ReadAgentPacket(inFD);
        close(inFD);
        id message=packet?[NSJSONSerialization JSONObjectWithData:packet options:0 error:nil]:nil;
        if(![message isKindOfClass:NSDictionary.class]||![meta[@"id"] isEqual:message[@"id"]])return;
        int outFD=AgentPipe(output,O_WRONLY);
        if(outFD<0)return;
        if(fcntl(outFD,F_SETNOSIGPIPE,1)<0){close(outFD);return;}
        dispatch_async(dispatch_get_main_queue(),^{
            __block BOOL replied=NO;
            AgentReply reply=^(NSDictionary *result){
                if(replied)return;
                replied=YES;
                AgentRespond(outFD,result);
            };
            if(expires<NSDate.date.timeIntervalSince1970){reply(@{@"status":@"expired"});return;}
            handler(message,reply);
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW,12*NSEC_PER_SEC),dispatch_get_main_queue(),^{
                if(!replied)reply(@{@"status":@"error",@"reason":@"timeout"});
            });
        });
    });
}
@end
