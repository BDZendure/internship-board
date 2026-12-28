static BOOL IntermediaryHost(NSString *host) {
    for(NSString *domain in @[@"jobright.ai",@"intern-list.com",@"linkedin.com",@"indeed.com",@"simplify.jobs"]){
        if([host isEqual:domain]||[host hasSuffix:[@"." stringByAppendingString:domain]])return YES;
    }
    return NO;
}

static NSString *EmployerLabel(NSString *value) {
    NSString *s=value.lowercaseString;
    return [s stringByReplacingOccurrencesOfString:@"[^a-z0-9]" withString:@"" options:NSRegularExpressionSearch range:NSMakeRange(0,s.length)];
}

// A hostname is only a first check. The isolated form script must also
// verify the employer and role on the live page before inspecting or writing.
// Unfamiliar domains need an explicit check in the native window.
static BOOL EmployerHost(NSString *host,NSString *company) {
    if(!company.length||IntermediaryHost(host))return NO;
    NSArray *parts=[host componentsSeparatedByString:@"."];
    if(parts.count<2||![@[@"com",@"org",@"net",@"io",@"ai",@"co",@"tech",@"dev",@"edu"] containsObject:parts.lastObject])return NO;
    for(NSUInteger i=0;i+2<parts.count;i++)
        if(![@[@"www",@"careers",@"jobs",@"career",@"job",@"join",@"apply",@"talent",@"recruiting",@"work"] containsObject:parts[i]])return NO;
    NSString *domain=parts[parts.count-2];
    if(domain.length<2)return NO;
    NSString *shortName=[company stringByReplacingOccurrencesOfString:@"[ ,]+(inc[.]?|llc|corp[.]?|corporation|ltd[.]?)$"
        withString:@"" options:NSRegularExpressionSearch|NSCaseInsensitiveSearch range:NSMakeRange(0,company.length)];
    return [domain isEqual:EmployerLabel(company)]||[domain isEqual:EmployerLabel(shortName)];
}

// A posting ID in the query is just as significant as an ID in a slug.
// Keep duplicate keys in the comparison and bind hash-based application routes.
static NSArray *Requisitions(NSURL *url) {
    NSMutableArray *ids=[NSMutableArray array];
    for(NSURLQueryItem *pair in [NSURLComponents componentsWithURL:url resolvingAgainstBaseURL:NO].queryItems){
        NSString *name=pair.name.lowercaseString;
        if([name rangeOfString:@"^(gh_jid|job_?code|job_?id|job|req_?id|requisition_?id|id|posting_?id|vacancy_?id)$"
                       options:NSRegularExpressionSearch].location!=NSNotFound)
            [ids addObject:@[name,pair.value?:@""]];
    }
    return ids;
}
static BOOL SameGeneralJob(NSURL *job,NSURL *target,NSString *company) {
    NSString *host=job.host.lowercaseString;
    if(![target.host.lowercaseString isEqual:host]||!EmployerHost(host,company))return NO;
    if([job isEqual:target])return YES;
    NSArray *ids=Requisitions(job);
    if(![ids isEqual:Requisitions(target)])return NO;
    NSString *fragment=target.fragment?:@"";
    if(![fragment isEqual:job.fragment?:@""]&&(job.fragment.length||![@[@"apply",@"application"] containsObject:fragment]))return NO;
    if(ids.count==1&&[ids[0][1] length])return YES;
    if(![(job.query?:@"") isEqual:target.query?:@""])return NO;
    NSString *base=[NSURLComponents componentsWithURL:job resolvingAgainstBaseURL:NO].percentEncodedPath;
    NSString *path=[NSURLComponents componentsWithURL:target resolvingAgainstBaseURL:NO].percentEncodedPath;
    return [path isEqual:base]||[path isEqual:[base stringByAppendingPathComponent:@"apply"]]||
           [path isEqual:[base stringByAppendingPathComponent:@"application"]];
}
