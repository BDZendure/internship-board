// One shared login, entered in native controls. Never pass it to the board.
#import <Cocoa/Cocoa.h>
#import <sys/stat.h>
#import <fcntl.h>
#import <unistd.h>

static BOOL PortalEmail(NSString *address) {
    return [address isKindOfClass:NSString.class] && address.length<=320 &&
        [address rangeOfString:@"^[^@\\s]+@[^@\\s]+[.][^@\\s]+$" options:NSRegularExpressionSearch].location!=NSNotFound;
}

@interface PortalStore : NSObject
@property(nonatomic,readonly) NSURL *folder, *file;
- (instancetype)initWithFolder:(NSURL *)folder;
@end

@implementation PortalStore
- (instancetype)init {
    NSURL *base=[NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask].firstObject;
    NSString *name=[NSBundle.mainBundle.bundleIdentifier stringByAppendingString:@".login"];
    return [self initWithFolder:[base URLByAppendingPathComponent:name isDirectory:YES]];
}
- (instancetype)initWithFolder:(NSURL *)folder {
    if ((self=[super init])) {
        _folder=folder;
        _file=[folder URLByAppendingPathComponent:@"login.json"];
    }
    return self;
}
- (int)directoryForWriting:(BOOL)create {
    if (!self.folder.isFileURL) return -1;
    const char *path=self.folder.fileSystemRepresentation;
    if(create && mkdir(path,0700)!=0 && errno!=EEXIST) return -1;
    int fd=open(path,O_RDONLY|O_DIRECTORY|O_CLOEXEC|O_NOFOLLOW);
    if(fd<0) return -1;
    struct stat st;
    if(fstat(fd,&st)!=0 || st.st_uid!=geteuid() || (st.st_mode&0077)) {close(fd);return -1;}
    if(create) [self.folder setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:nil];
    return fd;
}
static BOOL privateLogin(struct stat st) {
    return S_ISREG(st.st_mode) && st.st_nlink==1 && st.st_uid==geteuid() && !(st.st_mode&0077);
}
- (NSDictionary *)read {
    int dir=[self directoryForWriting:NO];
    if(dir<0) return nil;
    int fd=openat(dir,"login.json",O_RDONLY|O_NOFOLLOW|O_CLOEXEC|O_NONBLOCK);
    close(dir);
    if(fd<0) return nil;
    struct stat st;
    if(fstat(fd,&st)!=0 || !privateLogin(st) || st.st_size<=0 || st.st_size>65536) {close(fd);return nil;}
    NSFileHandle *handle=[[NSFileHandle alloc] initWithFileDescriptor:fd closeOnDealloc:YES];
    NSData *data=[handle readDataUpToLength:65536 error:nil];
    [handle closeAndReturnError:nil];
    NSDictionary *value=data?[NSJSONSerialization JSONObjectWithData:data options:0 error:nil]:nil;
    if(![value isKindOfClass:NSDictionary.class] || value.count!=2 || !PortalEmail(value[@"email"]) ||
       ![value[@"password"] isKindOfClass:NSString.class] || ![value[@"password"] length]) return nil;
    return value;
}
- (BOOL)saveEmail:(NSString *)email password:(NSString *)password {
    if(!PortalEmail(email) || !password.length) return NO;
    NSData *data=[NSJSONSerialization dataWithJSONObject:@{@"email":email, @"password":password} options:0 error:nil];
    if(!data.length || data.length>65536) return NO;
    int dir=[self directoryForWriting:YES];
    if(dir<0) return NO;
    struct stat st;
    if(fstatat(dir,"login.json",&st,AT_SYMLINK_NOFOLLOW)==0 ? !privateLogin(st) : errno!=ENOENT) {
        close(dir);return NO;
    }
    NSString *temp=NSUUID.UUID.UUIDString;
    int fd=openat(dir,temp.UTF8String,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW|O_CLOEXEC,0600);
    if(fd<0){close(dir);return NO;}
    NSFileHandle *handle=[[NSFileHandle alloc] initWithFileDescriptor:fd closeOnDealloc:YES];
    BOOL ok=fchmod(fd,0600)==0 && [handle writeData:data error:nil] && [handle synchronizeAndReturnError:nil];
    ok=[handle closeAndReturnError:nil] && ok && renameat(dir,temp.UTF8String,dir,"login.json")==0;
    if(!ok) unlinkat(dir,temp.UTF8String,0);
    close(dir);
    return ok;
}
- (BOOL)remove {
    int dir=[self directoryForWriting:NO];
    if(dir<0) return NO;
    struct stat st;
    BOOL ok=fstatat(dir,"login.json",&st,AT_SYMLINK_NOFOLLOW)==0 && privateLogin(st) && unlinkat(dir,"login.json",0)==0;
    close(dir);return ok;
}
@end

// Copy only after an explicit native button press. Never overwrite a newer copy.
@interface PortalClipboard : NSObject
@property(nonatomic,strong) NSPasteboard *board;
@property(nonatomic) NSInteger token;
@end
@implementation PortalClipboard
- (instancetype)initWithBoard:(NSPasteboard *)board {
    if ((self=[super init])) {
        _board=board; _token=-1;
        [[NSNotificationCenter defaultCenter] addObserver:self selector:@selector(clear:) name:NSApplicationWillTerminateNotification object:nil];
        [NSWorkspace.sharedWorkspace.notificationCenter addObserver:self selector:@selector(clear:) name:NSWorkspaceWillSleepNotification object:nil];
    }
    return self;
}
- (void)clear:(NSNotification *)notification {
    if (self.token>=0 && self.board.changeCount==self.token) [self.board clearContents];
    self.token=-1;
}
- (BOOL)put:(NSString *)text {
    if (!text.length) return NO;
    NSPasteboardItem *item=[NSPasteboardItem new];
    [item setData:NSData.data forType:@"org.nspasteboard.ConcealedType"];
    [item setData:NSData.data forType:@"org.nspasteboard.TransientType"];
    [item setString:text forType:NSPasteboardTypeString];
    [self.board prepareForNewContentsWithOptions:NSPasteboardContentsCurrentHostOnly];
    if (![self.board writeObjects:@[item]]) return NO;
    NSInteger count=self.token=self.board.changeCount;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,30*NSEC_PER_SEC),dispatch_get_main_queue(),^{
        if (count==self.token) [self clear:nil];
    });
    return YES;
}
@end

// Keep AppKit's secure editor and draw the same double outline as board inputs.
@interface PortalForm : NSView
@property(nonatomic,weak) NSTextField *activeField;
@end
@implementation PortalForm
- (void)viewDidMoveToWindow {
    [super viewDidMoveToWindow];
    [NSNotificationCenter.defaultCenter removeObserver:self];
    if(self.window) [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(refreshFocus:) name:NSWindowDidUpdateNotification object:self.window];
}
- (void)refreshFocus:(NSNotification *)note {
    NSTextField *active=nil;
    for (NSView *view in self.subviews) {
        if ([view isKindOfClass:NSTextField.class] && [(NSTextField *)view currentEditor]) { active=(NSTextField *)view; break; }
    }
    if (self.activeField!=active) { self.activeField=active; self.needsDisplay=YES; }
}
- (void)drawRect:(NSRect)dirtyRect {
    [super drawRect:dirtyRect];
    if (!self.activeField) return;
    [NSColor.blackColor setStroke];
    NSRect r=self.activeField.frame;
    for (int i=0;i<2;i++) {
        CGFloat offset=i?3.5:0.5;
        NSBezierPath *path=[NSBezierPath bezierPathWithRoundedRect:NSInsetRect(r,-offset,-offset) xRadius:6+offset yRadius:6+offset];
        path.lineWidth=i?2.5:1; [path stroke];
    }
}
@end

@interface PortalLogins : NSObject
@property(nonatomic,strong) PortalStore *store;
@property(nonatomic,strong) PortalClipboard *clipboard;
@property(nonatomic,strong) NSAlert *sheet;
@property(nonatomic,strong) NSTextField *email, *feedback;
@property(nonatomic,strong) NSSecureTextField *password;
@property(nonatomic,strong) NSButton *saveButton, *removeButton, *emailButton, *passwordButton;
@end

@implementation PortalLogins
- (void)reload {
    NSDictionary *saved=[self.store read];
    self.email.stringValue=saved[@"email"]?:@"";
    self.password.stringValue=@"";
    self.password.placeholderString=saved?@"Saved • Leave blank to keep":@"Job portal password";
    self.removeButton.hidden=!saved;
    self.passwordButton.enabled=self.emailButton.enabled=(saved!=nil);
    self.saveButton.title=saved?@"Update login":@"Save login";
    self.feedback.stringValue=saved?@"Login saved on this Mac. Copies clear after 30 seconds.":@"Enter the email and password you want to use on job portals.";
}
- (void)save:(id)sender {
    NSString *email=[self.email.stringValue stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    NSString *password=self.password.stringValue;
    if(!password.length) password=[self.store read][@"password"];
    if(!PortalEmail(email)){self.feedback.stringValue=@"Enter a valid email.";return;}
    if(!password.length){self.feedback.stringValue=@"Enter a password.";return;}
    if(![self.store saveEmail:email password:password]){self.feedback.stringValue=@"Could not save. Check the permissions for Application Support.";return;}
    [self.clipboard clear:nil];
    [self reload];
}
- (void)remove:(id)sender {
    NSAlert *alert=[NSAlert new];
    alert.messageText=@"Remove the saved login from this Mac?";
    alert.informativeText=@"This leaves employer accounts unchanged.";
    [alert addButtonWithTitle:@"Cancel"]; [alert addButtonWithTitle:@"Remove"].hasDestructiveAction=YES;
    if([alert runModal]!=NSAlertSecondButtonReturn) return;
    if(![self.store remove]){self.feedback.stringValue=@"Could not remove the saved login.";return;}
    [self.clipboard clear:nil]; [self reload];self.feedback.stringValue=@"Login removed.";
}
- (void)copyField:(id)sender {
    if(!self.clipboard) self.clipboard=[[PortalClipboard alloc] initWithBoard:NSPasteboard.generalPasteboard];
    NSString *value=[self.store read][sender==self.passwordButton?@"password":@"email"];
    self.feedback.stringValue=[self.clipboard put:value]?@"Copied for 30 seconds. Other apps may read the clipboard.":@"Could not copy.";
}
- (NSButton *)action:(NSString *)label x:(CGFloat)x y:(CGFloat)y width:(CGFloat)width selector:(SEL)selector {
    NSButton *button=[NSButton buttonWithTitle:label target:self action:selector];
    button.frame=NSMakeRect(x,y,width,32);
    [self.sheet.accessoryView addSubview:button];
    return button;
}
- (void)buildSheet {
    if(!self.store) self.store=[PortalStore new];
    self.sheet=[NSAlert new];
    self.sheet.messageText=@"Shared job portal login";
    self.sheet.informativeText=@"Stored without encryption in Application Support. Software running as you can read it. A leak at one portal can affect every account using this password.";
    [self.sheet addButtonWithTitle:@"Done"];
    NSView *view=[[PortalForm alloc] initWithFrame:NSMakeRect(0,0,426,192)];
    self.sheet.accessoryView=view;
    self.email=[NSTextField textFieldWithString:@""];
    self.email.placeholderString=@"you@example.com";
    self.password=[[NSSecureTextField alloc] initWithFrame:NSZeroRect];
    NSInteger y=154;
    for (NSTextField *field in @[self.email,self.password]) {
        NSString *title=field==self.email?@"Email":@"Password";
        NSTextField *label=[NSTextField labelWithString:title];
        label.frame=NSMakeRect(0,y+4,78,20); [view addSubview:label];
        field.accessibilityLabel=title;field.frame=NSMakeRect(80,y,259,29);
        field.focusRingType=NSFocusRingTypeNone;
        field.bezelStyle=NSTextFieldRoundedBezel;field.usesSingleLineMode=YES;field.automaticTextCompletionEnabled=NO;
        [view addSubview:field];y-=41;
    }
    self.emailButton=[self action:@"Copy" x:346 y:153 width:83 selector:@selector(copyField:)];
    self.emailButton.accessibilityLabel=@"Copy saved email";
    self.passwordButton=[self action:@"Copy" x:346 y:112 width:83 selector:@selector(copyField:)];
    self.passwordButton.accessibilityLabel=@"Copy saved password";
    self.removeButton=[self action:@"Remove…" x:-6 y:65 width:114 selector:@selector(remove:)];
    self.saveButton=[self action:@"Save login" x:302 y:65 width:130 selector:@selector(save:)];
    self.feedback=[NSTextField wrappingLabelWithString:@""];
    self.feedback.frame=NSMakeRect(0,6,426,44);
    self.feedback.font=[NSFont systemFontOfSize:12];self.feedback.textColor=NSColor.secondaryLabelColor;
    [view addSubview:self.feedback];[self reload];
}
- (void)showFor:(NSWindow *)parent {
    [self buildSheet];
    [self.sheet beginSheetModalForWindow:parent completionHandler:^(NSModalResponse result){
        self.password.stringValue=@"";self.email.stringValue=@"";self.sheet=nil;
    }];
    [self.sheet.window makeFirstResponder:self.email];
}
@end
