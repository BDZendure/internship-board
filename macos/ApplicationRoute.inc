static BOOL IntermediaryHost(NSString *host) {
    for(NSString *domain in @[@"jobright.ai",@"intern-list.com",@"linkedin.com",@"indeed.com",@"simplify.jobs"]){
        if([host isEqual:domain]||[host hasSuffix:[@"." stringByAppendingString:domain]])return YES;
    }
    return NO;
}

static BOOL JobrightListing(NSURL *url) {
    NSString *host=url.host.lowercaseString;
    return PublicApplicationURL(url)&&([host isEqual:@"jobright.ai"]||[host isEqual:@"www.jobright.ai"])&&
        [url.path rangeOfString:@"^/jobs/info/[a-zA-Z0-9_-]+/?$" options:NSRegularExpressionSearch].location!=NSNotFound;
}

// A posting ID in the query is just as significant as an ID in a slug.
// Keep duplicate keys in the comparison and bind hash-based application routes.
static NSArray *Requisitions(NSURL *url) {
    NSMutableArray *ids=[NSMutableArray array];
    for(NSURLQueryItem *pair in [NSURLComponents componentsWithURL:url resolvingAgainstBaseURL:NO].queryItems){
        NSString *name=pair.name.lowercaseString;
        if([name rangeOfString:@"^(gh_jid|job_?code|job_?id|job|pid|position_?id|job_?posting_?id|job_?opening_?id|req_?id|requisition_?id|id|posting_?id|vacancy_?id)$"
                       options:NSRegularExpressionSearch].location!=NSNotFound)
            [ids addObject:@[name,pair.value?:@""]];
    }
    return ids;
}
// A redirect can move a posting number from a path to a query or vice versa.
// Trust only an exact origin or an explicit employer pair, never a shared ATS
// suffix. A login, changed tenant or different requisition stays browse-only.
static BOOL RelatedCareerHosts(NSString *source,NSString *target) {
    if([source isEqual:target])return YES;
    for(NSArray *group in @[@[@"www.metacareers.com",@"metacareers.com"],
                            @[@"lockheedmartin.eightfold.ai",@"www.lockheedmartinjobs.com",@"lockheedmartinjobs.com"]]){
        if([group containsObject:source]&&[group containsObject:target])return YES;
    }
    return NO;
}

static NSArray *PostingNumbers(NSURL *url) {
    NSMutableArray *numbers=[NSMutableArray array];
    NSArray *parts=url.pathComponents;
    for(NSUInteger i=1;i+1<parts.count;i++){
        if([@[@"job",@"jobs",@"job_details",@"apply",@"application"] containsObject:[parts[i] lowercaseString]]&&
           [parts[i+1] rangeOfString:@"^[0-9]+$" options:NSRegularExpressionSearch].location!=NSNotFound)
            [numbers addObject:parts[i+1]];
    }
    return numbers;
}

// Only fixed diagnostic codes leave the Mac. URL paths, tracking parameters
// and applicant tokens must never be copied into the queue or MCP response.
static NSString *GeneralRouteIssue(NSURL *job,NSURL *target) {
    BOOL sameHost=[target.host.lowercaseString isEqual:job.host.lowercaseString];
    if(!RelatedCareerHosts(job.host.lowercaseString,target.host.lowercaseString))return @"host_changed";
    NSString *fragment=target.fragment?:@"";
    if(![fragment isEqual:job.fragment?:@""]&&(job.fragment.length||![@[@"apply",@"application"] containsObject:fragment]))
        return @"route_changed";
    NSArray *ids=Requisitions(job),*nextIDs=Requisitions(target);
    NSArray *numbers=PostingNumbers(job),*nextNumbers=PostingNumbers(target);
    if(numbers.count>1||nextNumbers.count>1||ids.count>1||nextIDs.count>1)return @"ambiguous_job_id";
    NSString *path=[NSURLComponents componentsWithURL:target resolvingAgainstBaseURL:NO].percentEncodedPath;
    if([path rangeOfString:@"%(2f|5c|2e|00)|/(login|auth|signin|sign-in|register)(/|$)"
                    options:NSRegularExpressionSearch|NSCaseInsensitiveSearch].location!=NSNotFound)return @"route_changed";
    // Some portals keep the selected posting in the session. The application
    // can drop the ID, but a supplied ID must still agree with the posting.
    NSString *route=@"^/(?:[a-z]{2}(?:[-_][a-z]{2})?/)?(?:careers/)?(?:jobs?/)?(?:apply|application)(?:/[0-9]+)?/?$";
    BOOL applicationRoute=[path rangeOfString:route options:NSRegularExpressionSearch|NSCaseInsensitiveSearch].location!=NSNotFound;
    if(!nextNumbers.count&&!nextIDs.count){
        if(applicationRoute)return nil;
        if(!sameHost)return @"host_changed";
        NSString *base=[NSURLComponents componentsWithURL:job resolvingAgainstBaseURL:NO].percentEncodedPath;
        if([path isEqual:base]||[path isEqual:[base stringByAppendingPathComponent:@"apply"]]||
           [path isEqual:[base stringByAppendingPathComponent:@"application"]])return nil;
        return @"route_changed";
    }
    if(numbers.count){
        NSString *number=numbers.firstObject;
        if((nextNumbers.count&&![number isEqual:nextNumbers.firstObject])||
           (nextIDs.count&&![number isEqual:nextIDs[0][1]]))return @"job_id_changed";
        if(ids.count&&nextIDs.count&&![ids isEqual:nextIDs])return @"job_id_changed";
        if((!nextNumbers.count||!sameHost)&&!applicationRoute)return @"route_changed";
        return nil;
    }
    if(!sameHost)return @"host_changed";
    if(ids.count&&nextNumbers.count&&[ids[0][1] isEqual:nextNumbers.firstObject]&&!nextIDs.count&&applicationRoute)return nil;
    if(![ids isEqual:nextIDs]||!ids.count||![ids[0][1] length])return @"job_id_changed";
    if(nextNumbers.count&&![nextNumbers.firstObject isEqual:ids[0][1]])return @"job_id_changed";
    return nil;
}
