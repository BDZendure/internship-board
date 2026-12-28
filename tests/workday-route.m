#import "../macos/PortalLogins.m"
#import "../macos/Workday.m"
int main(void){
    @autoreleasepool {
        NSURL *job=[NSURL URLWithString:@"https://example.wd5.myworkdayjobs.com/Jobs/job/Troy-MI---USA/Engineer_J12345"];
        NSString *manual=@"https://example.wd5.myworkdayjobs.com/en-US/Jobs/job/Troy%2C-MI---USA/Engineer_J12345/apply/applyManually";
        NSCAssert(SameWorkdayJob(job,job),@"current posting");
        NSCAssert(SameWorkdayJob(job,[NSURL URLWithString:manual]),@"localized application");
        for(NSArray *change in @[@[@"example.",@"other."],@[@"Jobs/",@"Other/"],@[@"J12345",@"J12346"],
                                @[@"Troy",@"Detroit"],@[@"Engineer",@"Product"],@[@"https:",@"http:"],
                                @[@"applyManually",@"submit"],@[@"Jobs/",@"Jobs%2F"],@[@"wd5",@"wd1"]]){
            NSURL *different=[NSURL URLWithString:[manual stringByReplacingOccurrencesOfString:change[0] withString:change[1]]];
            NSCAssert(!SameWorkdayJob(job,different),@"reject changed role or route");
        }
        puts("PASS Workday localized application binding, employer, tenant, role, location and requisition.");
    }
}
