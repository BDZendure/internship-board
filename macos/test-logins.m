#import "PortalLogins.m"
#import "Workday.m"
int main(void) {
    @autoreleasepool {
        [NSApplication sharedApplication];
        NSURL *root=[NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:NSUUID.UUID.UUIDString] isDirectory:YES];
        PortalStore *store=[[PortalStore alloc] initWithFolder:root];
        NSCAssert([store read]==nil,@"Empty at first use");
        PortalLogins *panel=[PortalLogins new]; panel.store=store; [panel buildSheet];
        NSCAssert([panel.password isKindOfClass:NSSecureTextField.class],@"Native secure field");
        NSCAssert(!panel.password.stringValue.length,@"Never show a saved password");
        panel.email.stringValue=@"nobody"; panel.password.stringValue=@"abcd";
        [panel save:nil]; NSCAssert(![store read],@"Reject invalid email");
        panel.email.stringValue=@"applicant@example.invalid"; [panel save:nil];
        NSCAssert(!panel.password.stringValue.length,@"Clear editor after save");
        NSCAssert([[store read][@"password"] isEqual:@"abcd"],@"One saved login");
        struct stat info;
        NSCAssert(!stat(root.fileSystemRepresentation,&info) && (info.st_mode&0777)==0700,@"Private folder");
        NSCAssert(!stat(store.file.fileSystemRepresentation,&info) && (info.st_mode&0777)==0600,@"Private file");
        panel.password.stringValue=@"changed fixture"; [panel save:nil];
        NSCAssert([[store read][@"password"] isEqual:@"changed fixture"],@"Update");
        panel.email.stringValue=@"replacement@example.invalid"; [panel save:nil];
        NSCAssert([[store read][@"email"] isEqual:@"replacement@example.invalid"] && [[store read][@"password"] isEqual:@"changed fixture"],@"Keep unchanged password");
        chmod(store.file.fileSystemRepresentation,0644);
        NSCAssert(![store read],@"Refuse broadly readable data");
        chmod(store.file.fileSystemRepresentation,0600);
        NSCAssert([store remove] && ![store read],@"Remove");
        NSURL *other=[root URLByAppendingPathComponent:@"untouched"];
        [@"unchanged" writeToURL:other atomically:YES encoding:NSUTF8StringEncoding error:nil];
        symlink(other.fileSystemRepresentation,store.file.fileSystemRepresentation);
        NSCAssert(![store read] && ![store saveEmail:@"test@example.org" password:@"new"],@"Do not follow links");
        NSCAssert([[NSString stringWithContentsOfURL:other encoding:NSUTF8StringEncoding error:nil] isEqual:@"unchanged"],@"Leave target intact");
        [NSFileManager.defaultManager removeItemAtURL:root error:nil];
        NSURL *valid=[NSURL URLWithString:@"https://example.wd5.myworkdayjobs.com/en-US/Careers/job/City/Role_123/apply/applyManually"];
        NSCAssert(WorkdayApplication(valid),@"Application accepted");
        for (NSString *invalid in @[@"http://example.wd5.myworkdayjobs.com/jobs/job/a/b", @"https://example.wd5.myworkdayjobs.com.evil.test/jobs/job/a/b", @"https://evil.test@example.wd5.myworkdayjobs.com/jobs/job/a/b", @"https://example.wd5.myworkdayjobs.com:8443/jobs/job/a/b", @"https://example.wd5.myworkdayjobs.com/jobs/home", @"https://example.wd5.myworkdayjobs.com/Careers/job/City/Role?token=example"]) {
            NSCAssert(!WorkdayApplication([NSURL URLWithString:invalid]),@"Only clean Workday job links");
        }
        puts("PASS shared login, update, permissions, symlink rejection, removal and Workday URLs");
    }
    return 0;
}
