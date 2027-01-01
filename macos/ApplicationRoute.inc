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
        if([name rangeOfString:@"^(gh_jid|job_?code|job_?id|job|req_?id|requisition_?id|id|posting_?id|vacancy_?id)$"
                       options:NSRegularExpressionSearch].location!=NSNotFound)
            [ids addObject:@[name,pair.value?:@""]];
    }
    return ids;
}
// Some vendors change the site name or locale but retain the requisition.
static NSString *PostingNumber(NSURL *url) {
    NSArray *parts=url.pathComponents;
    for(NSUInteger i=1;i+1<parts.count;i++){
        if([@[@"job",@"jobs"] containsObject:parts[i]]&&
           [parts[i+1] rangeOfString:@"^[0-9]+$" options:NSRegularExpressionSearch].location!=NSNotFound)
            return parts[i+1];
    }
    return nil;
}

static BOOL SameGeneralJob(NSURL *job,NSURL *target) {
    if(![target.host.lowercaseString isEqual:job.host.lowercaseString])return NO;
    if([job isEqual:target])return YES;
    NSArray *ids=Requisitions(job);
    if(![ids isEqual:Requisitions(target)])return NO;
    NSString *fragment=target.fragment?:@"";
    if(![fragment isEqual:job.fragment?:@""]&&(job.fragment.length||![@[@"apply",@"application"] containsObject:fragment]))return NO;
    NSString *number=PostingNumber(job);
    if(number)return [number isEqual:PostingNumber(target)];
    if(ids.count==1&&[ids[0][1] length])return YES;
    NSString *base=[NSURLComponents componentsWithURL:job resolvingAgainstBaseURL:NO].percentEncodedPath;
    NSString *path=[NSURLComponents componentsWithURL:target resolvingAgainstBaseURL:NO].percentEncodedPath;
    return [path isEqual:base]||[path isEqual:[base stringByAppendingPathComponent:@"apply"]]||
           [path isEqual:[base stringByAppendingPathComponent:@"application"]];
}
