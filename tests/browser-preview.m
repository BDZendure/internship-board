#import "../macos/PortalLogins.m"
#import "../macos/Workday.m"
#import "../macos/BrowserSession.m"

// Keep the production capture checks and JPEG encoder, replacing only WebKit
// and the window so this test needs no display, portal, or logged-in session.
@interface PreviewView : NSObject
@property(nonatomic,strong) NSURL *URL;
@property(nonatomic) NSRect bounds;
@property(nonatomic,getter=isLoading) BOOL loading;
@property(nonatomic) BOOL hasOnlySecureContent;
@property(nonatomic,copy) void (^pending)(NSImage *,NSError *);
@end
@implementation PreviewView
- (void)takeSnapshotWithConfiguration:(WKSnapshotConfiguration *)config completionHandler:(void (^)(NSImage *,NSError *))done {
    NSAssert(!self.pending,@"overlapping WebKit capture");
    NSAssert(NSEqualRects(config.rect,self.bounds)&&!config.afterScreenUpdates,@"capture only the current viewport");
    NSAssert(config.snapshotWidth.doubleValue==360,@"limit the pixel width on Retina displays");
    self.pending=done;
}
- (void)finish:(NSImage *)image {
    void (^done)(NSImage *,NSError *)=self.pending;
    self.pending=nil;
    NSAssert(done,@"expected one snapshot");
    done(image,nil);
}
@end

@interface PreviewWindow : NSObject
@end
@implementation PreviewWindow
- (CGFloat)backingScaleFactor {return 2;}
- (void)makeKeyAndOrderFront:(id)sender {NSAssert(NO,@"preview took focus");}
@end

static void rejected(BrowserSession *session) {
    __block NSDictionary *result=nil;
    [session preview:^(NSDictionary *value){result=value;}];
    NSCAssert([result isEqual:@{}],@"unsafe or overlapping request must return immediately");
}

int main(void){
    @autoreleasepool {
        BrowserSession *session=[BrowserSession new];
        PreviewView *portal=[PreviewView new];
        __attribute__((objc_precise_lifetime)) PreviewView *board=[PreviewView new];
        session.web=(id)portal;
        session.profileSource=(id)board;
        session.window=(id)[PreviewWindow new];
        board.URL=session.boardURL=[NSURL fileURLWithPath:@"/fixture/board.html"];
        portal.URL=session.job=[NSURL URLWithString:@"https://job-boards.greenhouse.io/example/jobs/123"];
        NSURL *other=[NSURL URLWithString:@"https://job-boards.greenhouse.io/example/jobs/124"];
        portal.bounds=NSMakeRect(0,0,1120,777);
        portal.hasOnlySecureContent=YES;
        session.phase=@"agent";
        session.agentID=@"fixture";
        session.agentReply=^(NSDictionary *value){NSCAssert(NO,@"preview interrupted the agent");};

        NSBitmapImageRep *source=[[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:72 pixelsHigh:50
            bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace
            bytesPerRow:0 bitsPerPixel:0];
        memset(source.bitmapData,255,source.bytesPerRow*source.pixelsHigh);
        NSImage *image=[[NSImage alloc] initWithCGImage:source.CGImage size:NSMakeSize(36,25)];
        __block NSDictionary *result=nil;
        void (^receive)(NSDictionary *)=^(NSDictionary *value){NSCAssert(!result,@"duplicate reply");result=value;};
        [session preview:receive];
        rejected(session);
        NSCAssert(!result&&session.previewPending,@"first capture stays in flight");
        [portal finish:image];
        NSData *bytes=[[NSData alloc] initWithBase64EncodedString:result[@"jpeg"] options:0];
        NSBitmapImageRep *decoded=[NSBitmapImageRep imageRepWithData:bytes];
        NSCAssert(bytes.length>2&&!memcmp(bytes.bytes,"\xff\xd8",2)&&decoded.pixelsWide==72&&decoded.pixelsHigh==50,@"valid JPEG");
        NSCAssert(result.count==2&&[result[@"captured"] doubleValue]>0&&!session.previewPending,@"only image and timestamp returned");
        NSCAssert([session.phase isEqual:@"agent"]&&[session.agentID isEqual:@"fixture"]&&session.agentReply&&!session.epoch,@"agent keeps control");

        result=nil;
        [session captureWithMasks:@[@[@0,@0,@0.5,@0.5]] reply:receive];
        [portal finish:image];
        bytes=[[NSData alloc] initWithBase64EncodedString:result[@"jpeg"] options:0];
        decoded=[NSBitmapImageRep imageRepWithData:bytes];
        NSCAssert(decoded&&[decoded colorAtX:10 y:10].brightnessComponent<0.3&&
                  [decoded colorAtX:60 y:40].brightnessComponent>0.9,@"redact top-left only on the MCP image");
        portal.URL=other;rejected(session);portal.URL=session.job;
        portal.loading=YES;rejected(session);portal.loading=NO;
        portal.hasOnlySecureContent=NO;rejected(session);portal.hasOnlySecureContent=YES;
        session.phase=@"stale";rejected(session);session.phase=@"parked";
        session.agentReply=nil;
        for(void (^change)(void) in @[^(){portal.URL=other;},^(){session.generation++;},^(){session.epoch++;},
                                      ^(){session.phase=@"stale";},^(){session.ended=YES;},^(){board.URL=nil;}]){
            result=nil;
            [session preview:receive];
            change();
            [portal finish:image];
            NSCAssert([result isEqual:@{}]&&!session.previewPending,@"discard invalidated capture");
            board.URL=session.boardURL;
            portal.URL=session.job;
            session.phase=@"parked";
            session.ended=NO;
        }
        result=nil;
        [session preview:receive];
        [portal finish:nil];
        NSCAssert([result isEqual:@{}]&&!session.previewPending,@"missing WebKit frame");
        puts("PASS private browser previews, JPEG encoding, navigation, overlap and agent isolation.");
    }
}
