#import "../macos/PortalLogins.m"
#import "../macos/Workday.m"
#import "../macos/BrowserSession.m"

static NSURL *fixtureURL(NSString *s){return [NSURL URLWithString:s];}
@interface NavFixture : NSObject
@property(nonatomic,strong) NSURLRequest *request;
@property(nonatomic,strong) id targetFrame;
@property(nonatomic) BOOL isMainFrame;
@property(nonatomic) BOOL shouldPerformDownload;
@property(nonatomic,copy) NSURL *URL;
@end
@implementation NavFixture
- (void)loadRequest:(NSURLRequest *)request {self.URL=request.URL;}
@end

static BOOL navigate(WorkdayWindow *s,NSURL *url,BOOL newTab) {
    NavFixture *n=[NavFixture new];
    n.isMainFrame=YES;n.request=[NSURLRequest requestWithURL:url];
    n.targetFrame=newTab?nil:n;
    __block NSInteger policy=-1;
    [s webView:(id)n decidePolicyForNavigationAction:(id)n decisionHandler:^(WKNavigationActionPolicy p){policy=p;}];
    n.targetFrame=nil;
    return newTab?policy==WKNavigationActionPolicyCancel&&[n.URL isEqual:url]:policy==WKNavigationActionPolicyAllow;
}
int main(void) {
    @autoreleasepool {
        NSURL *job=fixtureURL(@"https://careers.ibm.com/en_US/careers/JobDetail?jobId=131207");
        BrowserSession *s=[BrowserSession new];
        s.company=@"IBM";s.job=job;
        NSCAssert(PublicApplicationURL(job)&&!PortalApplication(job),@"general posting");
        NSCAssert([s matchesJob:job],@"queued link");
        NSCAssert(![s matchesJob:fixtureURL(@"https://careers.ibm.com/en_US/careers/JobDetail?jobId=131208")],@"different job id");
        NSCAssert([s matchesJob:fixtureURL(@"https://careers.ibm.com/en_US/careers/JobDetail")],@"same page after query ID drops");
        NSCAssert([s matchesJob:fixtureURL(@"https://careers.ibm.com/en_US/careers/Apply?lang=en")],@"application without a query ID");
        NSCAssert(![s matchesJob:fixtureURL(@"https://careers.ibm.com/en_US/careers/Apply/131208")],@"changing from a query to a different path ID");
        NSCAssert([s matchesJob:fixtureURL(@"https://careers.ibm.com/en_US/careers/Apply?jobId=131207")],@"same requisition");
        NSCAssert([s matchesJob:fixtureURL(@"https://careers.ibm.com/apply/131207")],@"move query ID to apply path");
        NSCAssert(![s matchesJob:fixtureURL(@"https://careers.ibm.com/apply/131208")],@"different application");
        NSURL *login=fixtureURL(@"https://login.ibm.com/authsvc/continue");
        NSCAssert(navigate(s,login,NO),@"sign-in redirects stay in this window");
        NSCAssert(navigate(s,login,YES),@"new target opens in this window");
        NSCAssert(!navigate(s,fixtureURL(@"http://example.org/"),NO),@"unsafe redirects stay blocked");
        NSCAssert(PublicApplicationURL(login)&&![s matchesJob:login],@"browse login without sharing");
        NSURL *ats=fixtureURL(@"https://apply.vendor.example/jobs/nn23#application");
        NSCAssert(![s matchesJob:ats],@"unrelated browsing does not change the queued job");
        s.job=ats;
        NSCAssert([s matchesJob:ats]&&[s canAttach:ats],@"queued recruiting vendor needs no toolbar approval");
        s.job=fixtureURL(@"https://www.metacareers.com/jobs/1079627324896327");
        s.company=@"Meta";
        NSCAssert([s matchesJob:s.job],@"brand does not have to equal hostname");
        NSCAssert([s matchesJob:fixtureURL(@"https://www.metacareers.com/jobs/1079627324896327/?ref=listing")],@"tracking query");
        NSCAssert(![s matchesJob:fixtureURL(@"https://www.metacareers.com/jobs/1079627324896328/")],@"another role");
        NSCAssert([s matchesJob:fixtureURL(@"https://www.metacareers.com/jobs/apply/1079627324896327/")],@"same Meta application");
        NSURL *application=fixtureURL(@"https://www.metacareers.com/jobs/apply/?ref=listing");
        NSCAssert(navigate(s,application,NO)&&[s matchesJob:application]&&[s canAttach:application],
                  @"Meta can redirect to an application without the posting number");
        NSCAssert([s matchesJob:fixtureURL(@"https://metacareers.com/apply")],@"approved employer alias without ID");
        NSCAssert([s matchesJob:fixtureURL(@"https://www.metacareers.com/profile/job_details/1079627324896327")],@"Meta detail path");
        NSCAssert(![s matchesJob:fixtureURL(@"https://www.metacareers.com/profile/job_details/1079627324896328")],@"other Meta detail page");
        NSCAssert(![s matchesJob:fixtureURL(@"https://www.metacareers.com/login")],@"login stays separate");
        NSCAssert(![s matchesJob:fixtureURL(@"https://unrelated.example/apply")],@"unrelated application without ID");
        NSCAssert([s matchesJob:fixtureURL(@"https://metacareers.com/apply?job_id=1079627324896327")],@"verified host alias");
        NSCAssert(![s matchesJob:fixtureURL(@"https://metacareers.com.evil.example/apply?job_id=1079627324896327")],@"no suffix or substring trust");
        NSCAssert(![s matchesJob:fixtureURL(@"https://www.metacareers.com/jobs/1079627324896327?pid=1")],@"conflicting posting");
        NSCAssert(![s matchesJob:fixtureURL(@"https://www.metacareers.com/jobs/1/apply?job_id=1079627324896327")],@"wrong path id");
        NSCAssert(![s matchesJob:fixtureURL(@"https://www.metacareers.com/jobs/1079627324896327/jobs/2")],@"ambiguous path");
        s.job=fixtureURL(@"https://lockheedmartin.eightfold.ai/careers/job/996477783255");
        for(NSString *suffix in @[@"apply",@"application/",@"apply?pid=996477783255&src=abc",@"application?positionId=996477783255",
                                 @"apply/996477783255",@"job/996477783255#apply",
                                 @"apply?jobId=996477783255",@"job/996477783255/apply"]){
            NSURL *page=fixtureURL([@"https://lockheedmartin.eightfold.ai/careers/" stringByAppendingString:suffix]);
            NSCAssert([s matchesJob:page]&&[s canAttach:page],@"same posting %@",suffix);
        }
        for(NSString *suffix in @[@"apply?pid=996477783256",@"apply?pid=996477783255&pid=2",
                                 @"apply?pid=996477783255&pid=996477783255",@"apply?pid=996477783255#other",
                                 @"apply/996477783254?jobId=996477783255",@"job/996477783255?positionId=2",
                                 @"apply?pid=996477783255&job_id=4",@"login?pid=996477783255"]){
            NSURL *page=fixtureURL([@"https://lockheedmartin.eightfold.ai/careers/" stringByAppendingString:suffix]);
            NSCAssert(![s matchesJob:page]&&![s canAttach:page],@"unknown or unrelated %@",suffix);
        }
        NSCAssert(![s matchesJob:fixtureURL(@"https://other.eightfold.ai/careers/apply?pid=996477783255")],@"no tenant change");
        NSCAssert([s matchesJob:fixtureURL(@"https://www.lockheedmartinjobs.com/apply?jobId=996477783255")],@"verified Lockheed redirect");
        s.job=fixtureURL(@"https://icbpjb.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/LazardProfessionalCareers/job/6606");
        s.company=@"Lazard";
        NSCAssert([s matchesJob:fixtureURL(@"https://icbpjb.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/LazardStudentCareers/job/6606")],@"same Oracle job under another site name");
        NSCAssert(![s matchesJob:fixtureURL(@"https://icbpjb.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/LazardStudentCareers/job/6677")],@"different Oracle job");
        s.job=fixtureURL(@"https://jobright.ai/jobs/123");s.company=@"Jobright";
        NSCAssert(![s matchesJob:s.job],@"aggregator cannot receive profile");
        s.job=fixtureURL(@"https://jobs.example.com/open/software-intern");s.company=@"Example, Inc.";
        NSCAssert([s matchesJob:fixtureURL(@"https://jobs.example.com/apply")],@"neither URL needs an ID");
        NSCAssert([s matchesJob:fixtureURL(@"https://jobs.example.com/open/software-intern/apply")],@"common apply transition");
        NSCAssert(![s matchesJob:fixtureURL(@"https://jobs.example.com/open/other-intern/apply")],@"different job path");
        s.job=fixtureURL(@"https://job-boards.greenhouse.io/example/jobs/123");
        NSCAssert([s matchesJob:s.job]&&![s matchesJob:fixtureURL(@"https://job-boards.greenhouse.io/example/jobs/124")],@"known adapters remain bound");
        for(NSString *bad in @[@"http://example.org/",@"file:///tmp/a",@"javascript:alert(1)",@"https://127.0.0.1/",
              @"https://name:pass@jobs.example.org/",@"https://[::1]/",@"https://example.org:8888/",@"https://intranet/",
              @"https://foo.local/",@"https://foo.localhost/",@"https://foo.internal/",@"https://foo.home.arpa/",@"https://example..com/",
              @"https://123.0x7f/",@"https://10.2.1.1/",@"https://example.org./"]){
            NSCAssert(!PublicApplicationURL(fixtureURL(bad)),@"unsafe %@",bad);
        }
        puts("PASS public browsing, queued vendor links, redirects and requisition isolation.");
    }
}
